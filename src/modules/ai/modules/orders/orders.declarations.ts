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
];

