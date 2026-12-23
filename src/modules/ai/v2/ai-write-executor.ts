import { ProductsService } from '@/modules/products/products.service';
import { FinanceService } from '@/modules/finance/finance.service';
import { createCategory, deleteCategory, getCategories } from '@/lib/db';
import { findIngredient, updateIngredientStock } from '@/modules/inventory/inventory.service';
import { AIAgentError } from '../errors/ai-error-handler';

export type ConfirmationActionType = 'CREATE' | 'UPDATE' | 'DELETE';

export interface PendingConfirmationPreview {
  title: string;
  description?: string;
  fields: Array<{ label: string; current?: string; proposed?: string; value?: string }>;
  consequences?: string;
  recordName?: string;
}

export const MUTATING_TOOLS = new Set([
  'createProduct',
  'updateProduct',
  'deleteProduct',
  'createCategory',
  'deleteCategory',
  'updateIngredientStock',
  'createExpense',
  'deleteExpense',
]);

export interface ClaimedApprovalRecord {
  id: string;
  tool_call_id: string;
  approval_id: string | null;
  restaurant_id: string;
  user_id: string;
  session_id: string | null;
  tool_name: string;
  action_type: ConfirmationActionType;
  args_json: Record<string, any>;
  preview_json: PendingConfirmationPreview;
  status: 'CONFIRMED';
  approved_by: string;
  approved_at: string;
}

export interface ResolvedWriteAction {
  actionType: ConfirmationActionType;
  resolvedArgs: Record<string, any>;
  preview: PendingConfirmationPreview;
}

/**
 * Validates and resolves a mutating tool's arguments into canonical IDs + preview
 * WITHOUT modifying the database.
 */
export async function resolveAndPreviewWriteTool(
  toolName: string,
  args: Record<string, any>,
  restaurantId: string,
  userId: string
): Promise<ResolvedWriteAction> {
  switch (toolName) {
    case 'createProduct': {
      const name = String(args?.name || '').trim();
      const price = Number(args?.price);
      if (!name || Number.isNaN(price) || price < 0) {
        throw new AIAgentError('VALIDATION_ERROR', 'Please provide a valid product name and non-negative price.');
      }
      const stockQty = args?.stock_quantity !== undefined ? Number(args.stock_quantity) : 0;
      const bufferQty = args?.buffer_quantity !== undefined ? Number(args.buffer_quantity) : 5;
      const counterVal = args?.counter?.trim() || '';
      const categoryVal = args?.category?.trim() || 'General';

      return {
        actionType: 'CREATE',
        resolvedArgs: {
          name,
          price,
          category: categoryVal,
          counter: counterVal,
          description: args?.description?.trim() || '',
          stock_quantity: stockQty,
          buffer_quantity: bufferQty,
          status: args?.status,
          is_active: args?.is_active !== false,
        },
        preview: {
          title: 'Create Product',
          recordName: name,
          fields: [
            { label: 'Item', value: name },
            { label: 'Category', value: categoryVal },
            ...(counterVal ? [{ label: 'Counter', value: counterVal }] : []),
            { label: 'Price', value: `₹${price}` },
            { label: 'Stock / Buffer', value: `${stockQty} / ${bufferQty}` },
            { label: 'Status', value: args?.status || (stockQty <= 0 ? 'OUT_OF_STOCK' : 'AVAILABLE') },
          ],
        },
      };
    }

    case 'updateProduct': {
      const target = String(args?.product_name_or_id || '').trim();
      if (!target) {
        throw new AIAgentError('VALIDATION_ERROR', 'Please specify which product to update.');
      }
      const current = await ProductsService.findProduct(restaurantId, target);
      if (!current) {
        throw new AIAgentError('NOT_FOUND', `Could not find an active product matching "${target}".`);
      }

      const fields: Array<{ label: string; current?: string; proposed?: string }> = [];
      const updates: Record<string, any> = {};

      if (args.name !== undefined && String(args.name).trim() !== current.name) {
        updates.name = String(args.name).trim();
        fields.push({ label: 'Name', current: current.name, proposed: updates.name });
      }
      if (args.description !== undefined && String(args.description).trim() !== current.description) {
        updates.description = String(args.description).trim();
        fields.push({ label: 'Description', current: current.description || '—', proposed: updates.description });
      }
      if (args.price !== undefined && Number(args.price) !== current.price) {
        const newPrice = Number(args.price);
        if (Number.isNaN(newPrice) || newPrice < 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'New price must be a valid non-negative number.');
        }
        updates.price = newPrice;
        fields.push({ label: 'Price', current: `₹${current.price}`, proposed: `₹${newPrice}` });
      }
      if (args.category !== undefined && String(args.category).trim() !== current.category) {
        updates.category = String(args.category).trim();
        fields.push({ label: 'Category', current: current.category || 'None', proposed: updates.category });
      }
      if (args.counter !== undefined && String(args.counter).trim() !== current.counter) {
        updates.counter = String(args.counter).trim();
        fields.push({ label: 'Counter', current: current.counter || 'Unassigned', proposed: updates.counter });
      }
      if (args.stock_quantity !== undefined || args.stock_delta !== undefined) {
        const newStock =
          args.stock_quantity !== undefined
            ? Number(args.stock_quantity)
            : Number(current.stock_quantity || 0) + Number(args.stock_delta || 0);
        if (Number.isNaN(newStock) || newStock < 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Resulting stock quantity cannot be negative.');
        }
        updates.stock_quantity = newStock;
        fields.push({ label: 'Stock Quantity', current: String(current.stock_quantity), proposed: String(newStock) });
      }
      if (args.buffer_quantity !== undefined && Number(args.buffer_quantity) !== current.buffer_quantity) {
        const newBuffer = Number(args.buffer_quantity);
        if (Number.isNaN(newBuffer) || newBuffer < 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Buffer quantity cannot be negative.');
        }
        updates.buffer_quantity = newBuffer;
        fields.push({ label: 'Buffer Quantity', current: String(current.buffer_quantity), proposed: String(newBuffer) });
      }
      if (args.status !== undefined && args.status !== current.status) {
        updates.status = args.status;
        fields.push({ label: 'Status', current: current.status, proposed: args.status });
      }
      if (args.is_active !== undefined && Boolean(args.is_active) !== current.is_active) {
        updates.is_active = Boolean(args.is_active);
        fields.push({
          label: 'Visibility',
          current: current.is_active ? 'Active' : 'Inactive',
          proposed: updates.is_active ? 'Active' : 'Inactive',
        });
      }

      if (Object.keys(updates).length === 0) {
        throw new AIAgentError('VALIDATION_ERROR', `No changes detected for "${current.name}".`);
      }

      return {
        actionType: 'UPDATE',
        resolvedArgs: { productId: current.id, productName: current.name, updates },
        preview: {
          title: `Update ${current.name}`,
          recordName: current.name,
          fields,
        },
      };
    }

    case 'deleteProduct': {
      const target = String(args?.product_name_or_id || '').trim();
      if (!target) {
        throw new AIAgentError('VALIDATION_ERROR', 'Please specify which product to delete.');
      }
      const current = await ProductsService.findProduct(restaurantId, target);
      if (!current) {
        throw new AIAgentError('NOT_FOUND', `Could not find an active product matching "${target}".`);
      }
      return {
        actionType: 'DELETE',
        resolvedArgs: { productId: current.id, productName: current.name },
        preview: {
          title: `Delete ${current.name}`,
          recordName: current.name,
          fields: [
            { label: 'Item', value: current.name },
            { label: 'Category', value: current.category || 'None' },
            { label: 'Current Price', value: `₹${current.price}` },
          ],
          consequences: 'This product will be deactivated and removed from the active menu.',
        },
      };
    }

    case 'createCategory': {
      const name = String(args?.name || '').trim();
      if (!name) {
        throw new AIAgentError('VALIDATION_ERROR', 'Category name is required.');
      }
      return {
        actionType: 'CREATE',
        resolvedArgs: { name },
        preview: {
          title: 'Create Category',
          recordName: name,
          fields: [{ label: 'Category Name', value: name }],
        },
      };
    }

    case 'deleteCategory': {
      const target = String(args?.category_name_or_id || '').trim();
      if (!target) {
        throw new AIAgentError('VALIDATION_ERROR', 'Please specify which category to delete.');
      }
      const cats = await getCategories(restaurantId);
      const found = cats.find(
        (c: any) =>
          String(c.id).toLowerCase() === target.toLowerCase() ||
          String(c.name).toLowerCase() === target.toLowerCase()
      );
      if (!found) {
        throw new AIAgentError('NOT_FOUND', `Category "${target}" was not found.`);
      }
      return {
        actionType: 'DELETE',
        resolvedArgs: { categoryId: found.id, categoryName: found.name },
        preview: {
          title: `Delete Category "${found.name}"`,
          recordName: found.name,
          fields: [{ label: 'Category', value: found.name }],
          consequences: 'Deleting this category may affect products grouped under it.',
        },
      };
    }

    case 'updateIngredientStock': {
      const target = String(args?.ingredient_name_or_id || '').trim();
      if (!target) {
        throw new AIAgentError('VALIDATION_ERROR', 'Please specify the ingredient name or ID.');
      }
      const match = await findIngredient(restaurantId, target);
      if (!match) {
        throw new AIAgentError('NOT_FOUND', `Could not find ingredient matching "${target}".`);
      }

      const currentQty = Number(match.current_stock || 0);
      let newQty = currentQty;
      if (args?.new_quantity !== undefined) {
        newQty = Number(args.new_quantity);
      } else if (args?.delta !== undefined) {
        newQty = currentQty + Number(args.delta);
      } else {
        throw new AIAgentError('VALIDATION_ERROR', 'Specify either new_quantity or delta.');
      }

      if (Number.isNaN(newQty) || newQty < 0) {
        throw new AIAgentError('VALIDATION_ERROR', 'Resulting stock quantity cannot be negative.');
      }

      return {
        actionType: 'UPDATE',
        resolvedArgs: { itemId: match.id, name: match.name, newQuantity: newQty, unit: match.unit },
        preview: {
          title: `Update Stock: ${match.name}`,
          recordName: match.name,
          fields: [
            { label: 'Ingredient', value: match.name },
            { label: 'Current Stock', current: `${currentQty} ${match.unit || ''}`.trim() },
            { label: 'New Stock', proposed: `${newQty} ${match.unit || ''}`.trim() },
          ],
        },
      };
    }

    case 'createExpense': {
      const category = String(args?.category || '').trim();
      const amount = Number(args?.amount);
      if (!category || Number.isNaN(amount) || amount <= 0) {
        throw new AIAgentError('VALIDATION_ERROR', 'Expense category and positive amount are required.');
      }
      const taxAmount = args?.tax_amount !== undefined ? Number(args.tax_amount) : 0;
      const paymentMethod = String(args?.payment_method || 'CASH').toUpperCase();
      const description = args?.description ? String(args.description).trim() : '';
      const transactionDate = args?.transaction_date
        ? String(args.transaction_date).trim()
        : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      const referenceNumber = args?.reference_number ? String(args.reference_number).trim() : '';

      return {
        actionType: 'CREATE',
        resolvedArgs: {
          category,
          amount,
          taxAmount,
          paymentMethod,
          description,
          transactionDate,
          referenceNumber,
          createdBy: userId,
        },
        preview: {
          title: 'Record Expense',
          recordName: `${category} (₹${amount})`,
          fields: [
            { label: 'Category', value: category },
            { label: 'Amount', value: `₹${amount}` },
            ...(taxAmount > 0 ? [{ label: 'GST / Tax', value: `₹${taxAmount}` }] : []),
            { label: 'Payment Method', value: paymentMethod },
            { label: 'Date', value: transactionDate },
            ...(description ? [{ label: 'Description', value: description }] : []),
          ],
        },
      };
    }

    case 'deleteExpense': {
      const transactionId = String(args?.transaction_id || '').trim();
      if (!transactionId) {
        throw new AIAgentError('VALIDATION_ERROR', 'Transaction ID is required to delete an expense.');
      }
      return {
        actionType: 'DELETE',
        resolvedArgs: { transactionId },
        preview: {
          title: 'Delete Expense Entry',
          recordName: transactionId,
          fields: [{ label: 'Transaction ID', value: transactionId }],
          consequences: 'This expense entry will be permanently removed from the finance ledger.',
        },
      };
    }

    default:
      throw new AIAgentError('VALIDATION_ERROR', `Unsupported mutating tool: ${toolName}`);
  }
}

/**
 * Direct write execution function.
 * Callable ONLY with a ClaimedApprovalRecord produced by AIApprovalService.claimApprovalDecision().
 * Never accepts tool arguments from client input.
 */
export async function executeApprovedWriteTool(
  claimed: ClaimedApprovalRecord,
  restaurantId: string
): Promise<any> {
  if (!claimed || claimed.status !== 'CONFIRMED' || !claimed.tool_call_id) {
    throw new AIAgentError('FORBIDDEN', 'Write execution requires a claimed approval record.', undefined, 403);
  }
  if (claimed.restaurant_id !== restaurantId) {
    throw new AIAgentError('FORBIDDEN', 'Cross-tenant write execution is prohibited.', undefined, 403);
  }

  const args = claimed.args_json || {};

  switch (claimed.tool_name) {
    case 'createProduct':
      return await ProductsService.createProduct(restaurantId, args as any);
    case 'updateProduct':
      return await ProductsService.updateProduct(restaurantId, args.productId, args.updates);
    case 'deleteProduct':
      return await ProductsService.deleteProduct(restaurantId, args.productId);
    case 'createCategory':
      return await createCategory(args.name, restaurantId);
    case 'deleteCategory':
      return await deleteCategory(restaurantId, args.categoryId);
    case 'updateIngredientStock':
      return await updateIngredientStock(restaurantId, args.itemId, args.newQuantity);
    case 'createExpense':
      return await FinanceService.createExpense({
        restaurantId,
        category: args.category,
        amount: args.amount,
        taxAmount: args.taxAmount,
        paymentMethod: args.paymentMethod,
        description: args.description,
        transactionDate: args.transactionDate,
        referenceNumber: args.referenceNumber,
        createdBy: args.createdBy,
      });
    case 'deleteExpense':
      return await FinanceService.deleteExpense(args.transactionId, restaurantId);
    default:
      throw new AIAgentError('VALIDATION_ERROR', `Unsupported approved tool: ${claimed.tool_name}`);
  }
}

