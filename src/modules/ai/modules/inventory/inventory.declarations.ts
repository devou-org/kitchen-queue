import type { AIToolMetadata } from '../ai-module.interface';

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

export const INVENTORY_TOOL_METADATA: Record<string, AIToolMetadata> = {
  getInventorySummary: {
    examples: [
      'Give me an overview of product stock status',
      'Kitne menu items low stock ya out of stock hain?',
      'Inventory summary dikhao',
      'How many active items are available vs out of stock?',
    ],
    notFor: 'Do not use for raw ingredient stock quantities.',
  },
  listLowStockIngredients: {
    examples: [
      'Which raw ingredients are low in stock or finished?',
      'Kaunsa raw material kam hai kitchen mein?',
      'List ingredients that need restocking today',
      'Out of stock ingredients dikhao',
    ],
    notFor: 'Do not use for finished menu dish prices or sales.',
  },
  updateIngredientStock: {
    examples: [
      'Set Chicken Breast stock to 25 kg',
      'Paneer ka stock 15 update karo',
      'Update cooking oil inventory quantity to 40',
      'Restock Basmati Rice to 50',
    ],
    notFor: 'Do not use for updating menu product prices or product stock.',
  },
};
