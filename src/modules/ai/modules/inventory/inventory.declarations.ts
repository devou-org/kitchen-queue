export const INVENTORY_TOOLS_DECLARATIONS = [
  {
    name: 'getInventorySummary',
    description: 'Returns current product stock status, low stock count, and out-of-stock menu items.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'listLowStockIngredients',
    description: 'Lists raw ingredients that are currently out of stock or below minimum stock threshold and need restocking.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'updateIngredientStock',
    description: 'Prepares a confirmation preview to update an ingredient current stock quantity. Requires explicit user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ingredient_name_or_id: { type: 'STRING', description: 'Ingredient name or UUID' },
        new_quantity: { type: 'NUMBER', description: 'New stock quantity' },
      },
      required: ['ingredient_name_or_id', 'new_quantity'],
    },
  },
];
