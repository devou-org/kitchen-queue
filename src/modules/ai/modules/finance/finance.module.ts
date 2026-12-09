import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { FINANCE_TOOLS_DECLARATIONS, FINANCE_TOOL_METADATA } from './finance.declarations';
import { FinanceService } from '@/modules/finance/finance.service';
import { pool } from '@/lib/db';
import { AIConfirmationService } from '../../security/ai-confirmation.service';
import { AIAgentError } from '../../errors/ai-error-handler';

export class FinanceAIModule implements IAIModule {
  readonly name: AIModuleName = 'finance';
  readonly description =
    'Financial ledger, P&L summary (revenue, COGS, operating expenses, net profit, margin, tax liability), cash till reconciliation, and manual expense entries.';

  getFunctionDeclarations(): any[] {
    return FINANCE_TOOLS_DECLARATIONS;
  }

  getToolMetadata(): Record<string, AIToolMetadata> {
    return FINANCE_TOOL_METADATA;
  }

  async execute(functionName: string, args: any, context: AIExecutionContext): Promise<any> {
    const { restaurantId, userId = 'admin', sessionId } = context;

    switch (functionName) {
      case 'getFinanceSummary': {
        return await FinanceService.getSummary(
          restaurantId,
          args?.start_date,
          args?.end_date
        );
      }

      case 'listFinanceTransactions': {
        return await FinanceService.getTransactions(restaurantId, {
          startDate: args?.start_date,
          endDate: args?.end_date,
          entryType: args?.entry_type || 'ALL',
          category: args?.category,
          paymentMethod: args?.payment_method,
          search: args?.search,
          limit: args?.limit ? Math.min(Number(args.limit), 100) : 25,
          page: 1,
        });
      }

      case 'getTillReconciliation': {
        const businessDate = args?.business_date || new Date().toISOString().split('T')[0];
        const [reconciliation, history] = await Promise.all([
          FinanceService.getTillReconciliation(restaurantId, businessDate),
          FinanceService.getTillHistory(restaurantId, 7),
        ]);
        return {
          business_date: businessDate,
          ...reconciliation,
          recent_history: history,
        };
      }

      case 'createExpense': {
        const category = String(args?.category || '').trim() || 'Operating Overhead';
        const amount = Number(args?.amount);
        if (Number.isNaN(amount) || amount <= 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please provide a valid positive expense amount.');
        }
        const taxAmount = args?.tax_amount !== undefined ? Number(args.tax_amount) : 0;
        if (Number.isNaN(taxAmount) || taxAmount < 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Tax amount must be a valid non-negative number.');
        }

        const paymentMethod = String(args?.payment_method || 'UPI').trim().toUpperCase();
        const transactionDate = args?.transaction_date || new Date().toISOString().split('T')[0];
        const description = args?.description ? String(args.description).trim() : '';
        const referenceNumber = args?.reference_number ? String(args.reference_number).trim() : undefined;

        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'createExpense',
          actionType: 'CREATE',
          args: {
            category,
            amount,
            taxAmount,
            paymentMethod,
            description,
            transactionDate,
            referenceNumber,
            createdBy: isUuid ? userId : undefined,
          },
          preview: {
            title: 'Record Expense',
            recordName: category,
            fields: [
              { label: 'Category', value: category },
              { label: 'Amount', value: `₹${amount}` },
              ...(taxAmount > 0 ? [{ label: 'Tax', value: `₹${taxAmount}` }] : []),
              { label: 'Payment Method', value: paymentMethod },
              { label: 'Date', value: transactionDate },
              ...(description ? [{ label: 'Description', value: description }] : []),
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'CREATE',
          preview: pending.preview_json,
          message: `Confirmation required to record ₹${amount} expense under "${category}".`,
        };
      }

      case 'deleteExpense': {
        const txId = String(args?.transaction_id || '').trim();
        if (!txId) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please provide the transaction ID to delete.');
        }

        const res = await pool.query(
          `SELECT id, category, amount, payment_method, description, to_char(transaction_date, 'YYYY-MM-DD') as transaction_date
           FROM finance_transactions
           WHERE id = $1 AND restaurant_id = $2 AND source IN ('PETTY_CASH', 'OVERHEAD', 'OTHER')
           LIMIT 1`,
          [txId, restaurantId]
        );

        if (res.rows.length === 0) {
          throw new AIAgentError(
            'NOT_FOUND',
            `Could not find a deletable manual expense matching ID "${txId}". Automated POS or purchase entries cannot be deleted.`
          );
        }

        const tx = res.rows[0];
        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'deleteExpense',
          actionType: 'DELETE',
          args: { transactionId: tx.id },
          preview: {
            title: 'Confirm Expense Deletion',
            recordName: `${tx.category} (₹${tx.amount})`,
            description: `Are you sure you want to delete this manual expense entry?`,
            consequences: 'The daily finance summary for this date will be recalculated.',
            fields: [
              { label: 'Category', value: tx.category },
              { label: 'Amount', value: `₹${tx.amount}` },
              { label: 'Date', value: tx.transaction_date },
              ...(tx.description ? [{ label: 'Description', value: tx.description }] : []),
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'DELETE',
          preview: pending.preview_json,
          message: `Explicit confirmation required to delete expense "${tx.category}" (₹${tx.amount}).`,
        };
      }

      default:
        throw new Error(`Tool function "${functionName}" is not handled by FinanceAIModule.`);
    }
  }
}

