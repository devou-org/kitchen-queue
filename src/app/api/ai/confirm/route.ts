import { NextRequest, NextResponse } from 'next/server';
import { AIAccessControlService } from '@/modules/ai/security/ai-access-control.service';
import { AIConfirmationService } from '@/modules/ai/security/ai-confirmation.service';
import { ProductsService } from '@/modules/products/products.service';
import { FinanceService } from '@/modules/finance/finance.service';
import { createCategory, deleteCategory, createLoyaltyReward, updateLoyaltyReward, deleteLoyaltyReward } from '@/lib/db';
import { updateIngredientStock } from '@/modules/inventory/inventory.service';
import { createInventoryItem, updateInventoryItem, recordWastage } from '@/lib/inventory';
import { classifyAIError, AIAgentError } from '@/modules/ai/errors/ai-error-handler';

export async function POST(request: NextRequest) {
  try {
    const auth = await AIAccessControlService.resolveRequestAuth(request);
    if (auth.errorResponse || !auth.restaurantId) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const { actionId, decision } = body;

    if (!actionId || (decision !== 'confirm' && decision !== 'cancel')) {
      return NextResponse.json(
        { success: false, error: 'Valid actionId and decision ("confirm" or "cancel") are required.' },
        { status: 400 }
      );
    }

    const profile = await AIAccessControlService.getAccessProfile({
      restaurantId: auth.restaurantId,
      isAdmin: Boolean(auth.isAdmin),
      permissions: auth.permissions,
    });

    const pending = await AIConfirmationService.claimPendingAction(
      actionId,
      auth.restaurantId,
      decision
    );

    if (decision === 'cancel') {
      return NextResponse.json({
        success: true,
        status: 'CANCELLED',
        message: `${pending.preview_json?.title || 'Action'} was cancelled.`,
      });
    }

    // Revalidate authorization & subscription immediately before execution
    AIAccessControlService.assertToolAuthorized(pending.tool_name, profile);

    try {
      let result: any;
      const args = pending.args_json || {};

      switch (pending.tool_name) {
        case 'createProduct':
          result = await ProductsService.createProduct(auth.restaurantId, args);
          break;
        case 'updateProduct':
          result = await ProductsService.updateProduct(auth.restaurantId, args.productId, args.updates);
          break;
        case 'deleteProduct':
          result = await ProductsService.deleteProduct(auth.restaurantId, args.productId);
          break;
        case 'createCategory':
          result = await createCategory(args.name, auth.restaurantId);
          break;
        case 'deleteCategory':
          result = await deleteCategory(auth.restaurantId, args.categoryId);
          break;
        case 'updateIngredientStock':
          result = await updateIngredientStock(auth.restaurantId, args.itemId, args.newQuantity);
          break;
        case 'addIngredient':
          result = await createInventoryItem(auth.restaurantId, args);
          break;
        case 'editIngredient':
          result = await updateInventoryItem(auth.restaurantId, args.itemId, args.updates);
          break;
        case 'deleteIngredient':
          result = await updateInventoryItem(auth.restaurantId, args.itemId, { is_active: false });
          break;
        case 'logWastage':
          result = await recordWastage(auth.restaurantId, {
            item_id: args.itemId,
            quantity: args.quantity,
            reason: args.reason,
          });
          break;
        case 'createLoyaltyReward':
          result = await createLoyaltyReward(auth.restaurantId, args);
          break;
        case 'updateLoyaltyReward':
          result = await updateLoyaltyReward(auth.restaurantId, args.rewardId, args.updates);
          break;
        case 'deleteLoyaltyReward':
          result = await deleteLoyaltyReward(auth.restaurantId, args.rewardId);
          break;
        case 'createExpense':
          result = await FinanceService.createExpense({
            restaurantId: auth.restaurantId,
            category: args.category,
            amount: args.amount,
            taxAmount: args.taxAmount,
            paymentMethod: args.paymentMethod,
            description: args.description,
            transactionDate: args.transactionDate,
            referenceNumber: args.referenceNumber,
            createdBy: args.createdBy,
          });
          break;
        case 'deleteExpense':
          result = await FinanceService.deleteExpense(args.transactionId, auth.restaurantId);
          break;
        default:
          throw new AIAgentError('VALIDATION_ERROR', `Unsupported confirmed tool: ${pending.tool_name}`);
      }

      await AIConfirmationService.markResult(pending.id, 'EXECUTED', result);

      return NextResponse.json({
        success: true,
        status: 'EXECUTED',
        toolName: pending.tool_name,
        result,
        message: `${pending.preview_json?.title || 'Operation'} completed successfully.`,
      });
    } catch (execErr: any) {
      await AIConfirmationService.markResult(pending.id, 'FAILED', { error: execErr.message });
      throw execErr;
    }
  } catch (err: unknown) {
    const classified = classifyAIError(err);
    console.error('API /api/ai/confirm error:', err);
    return NextResponse.json(
      { success: false, code: classified.code, error: classified.userMessage },
      { status: classified.statusCode }
    );
  }
}

