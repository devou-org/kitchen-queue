export const FINANCE_TOOLS_DECLARATIONS = [
  {
    name: 'getFinanceSummary',
    description:
      'Returns financial summary including total revenue, COGS expenses, operating expenses, total expenses, net profit, profit margin %, tax collected, tax paid, net tax liability, payment method breakdown, expense category breakdown, and daily trends.',
    parameters: {
      type: 'OBJECT',
      properties: {
        start_date: { type: 'STRING', description: 'YYYY-MM-DD start date (defaults to 30 days ago)' },
        end_date: { type: 'STRING', description: 'YYYY-MM-DD end date (defaults to today)' },
      },
    },
  },
  {
    name: 'listFinanceTransactions',
    description:
      'Lists income and expense ledger transactions with optional filters for date range, entry type (INCOME/EXPENSE), category, payment method, and search text.',
    parameters: {
      type: 'OBJECT',
      properties: {
        start_date: { type: 'STRING', description: 'YYYY-MM-DD start date' },
        end_date: { type: 'STRING', description: 'YYYY-MM-DD end date' },
        entry_type: { type: 'STRING', enum: ['ALL', 'INCOME', 'EXPENSE'], description: 'Filter by INCOME or EXPENSE' },
        category: { type: 'STRING', description: 'Optional category filter (e.g., Operating Overhead, POS Sales)' },
        payment_method: { type: 'STRING', description: 'Optional payment method (CASH, UPI, CARD, etc.)' },
        search: { type: 'STRING', description: 'Optional search in reference number, category, or description' },
        limit: { type: 'NUMBER', description: 'Max transactions to return (default 25)' },
      },
    },
  },
  {
    name: 'getTillReconciliation',
    description:
      'Returns cash till reconciliation for a business date (live system cash sales, cash expenses, and stored reconciliation) along with recent till history.',
    parameters: {
      type: 'OBJECT',
      properties: {
        business_date: { type: 'STRING', description: 'YYYY-MM-DD business date (defaults to today)' },
      },
    },
  },
  {
    name: 'createExpense',
    description:
      'Creates a confirmation card preview to record a manual petty cash or operating overhead expense. Call this tool immediately whenever the user asks to add/record an expense (the UI handles user confirmation).',
    parameters: {
      type: 'OBJECT',
      properties: {
        category: { type: 'STRING', description: 'Expense category (e.g., Operating Overhead, Utilities, Supplies, Maintenance)' },
        amount: { type: 'NUMBER', description: 'Total expense amount in INR' },
        tax_amount: { type: 'NUMBER', description: 'Optional GST/tax amount included in INR' },
        payment_method: { type: 'STRING', description: 'Payment method (CASH, UPI, CARD, BANK_TRANSFER)' },
        description: { type: 'STRING', description: 'Expense description or notes' },
        transaction_date: { type: 'STRING', description: 'YYYY-MM-DD date (defaults to today)' },
        reference_number: { type: 'STRING', description: 'Optional receipt or invoice reference number' },
      },
      required: ['category', 'amount'],
    },
  },
  {
    name: 'deleteExpense',
    description:
      'Creates a confirmation card preview to delete a manual petty cash / overhead expense transaction by UUID. Call this tool immediately when the user asks to delete an expense (the UI handles confirmation).',
    parameters: {
      type: 'OBJECT',
      properties: {
        transaction_id: { type: 'STRING', description: 'UUID of the manual expense transaction to delete' },
      },
      required: ['transaction_id'],
    },
  },
];

