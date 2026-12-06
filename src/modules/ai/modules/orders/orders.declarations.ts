export const ORDERS_TOOLS_DECLARATIONS = [
  {
    name: 'listOrders',
    description: 'Lists restaurant orders filtered by status (e.g., PENDING, PREPARING, READY, CLOSED, CANCELLED) and/or business date range.',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: { type: 'STRING', description: 'Optional order status filter (PENDING, PREPARING, READY, SERVED, CLOSED, CANCELLED)' },
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start date' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end date' },
        limit: { type: 'INTEGER', description: 'Max orders to return (default 25)' },
      },
    },
  },
  {
    name: 'getOrderStatus',
    description: 'Retrieves the status and details of a specific order by ticket number or order UUID.',
    parameters: {
      type: 'OBJECT',
      properties: {
        order_id_or_ticket: { type: 'STRING', description: 'Order UUID or ticket number (e.g., 12 or #12)' },
      },
      required: ['order_id_or_ticket'],
    },
  },
  {
    name: 'getOrderAndKitchenTimingAnalytics',
    description:
      'Returns comprehensive order lifecycle timing (acceptance, prep start, kitchen prep, serving, total completion, customer wait in HH:MM with avg/min/max/median), on-time vs delayed %, item/category prep times, peak bottleneck hours, delayed outliers, and previous-period comparison.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date_from: { type: 'STRING', description: 'YYYY-MM-DD start date (defaults to today)' },
        date_to: { type: 'STRING', description: 'YYYY-MM-DD end date (defaults to today)' },
        expected_prep_minutes: { type: 'NUMBER', description: 'Expected prep/wait threshold in minutes (default 20)' },
      },
    },
  },
];

