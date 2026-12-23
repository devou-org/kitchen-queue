import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { FINANCE_TOOLS_DECLARATIONS, FINANCE_TOOL_METADATA } from './finance.declarations';
import { FinanceService } from '@/modules/finance/finance.service';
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
    const { restaurantId } = context;

    switch (functionName) {
      case 'getFinanceSummary':
        return await FinanceService.getSummary(restaurantId, args?.start_date, args?.end_date);

      case 'listFinanceTransactions':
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

      case 'getTillReconciliation': {
        const businessDate =
          args?.business_date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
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

      case 'createExpense':
      case 'deleteExpense':
        throw new AIAgentError('FORBIDDEN', 'Mutating tools must be executed through approved tool calls.', undefined, 403);

      default:
        throw new Error(`Tool function "${functionName}" is not handled by FinanceAIModule.`);
    }
  }
}
