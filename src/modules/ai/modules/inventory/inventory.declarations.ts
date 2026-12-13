import type { AIToolMetadata } from '../ai-module.interface';

export const INVENTORY_TOOLS_DECLARATIONS = [
  {
    name: 'getInventorySummary',
    description: 'Returns BOTH raw inventory ingredients overview (total ingredients, stock value, low-stock & out-of-stock ingredients) AND menu product stock status.',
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
  {
    name: 'listIngredients',
    description: 'Lists raw ingredients in inventory with optional search or status filter (AVAILABLE, LOW_STOCK, OUT_OF_STOCK).',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Optional ingredient name search' },
        status: { type: 'STRING', enum: ['ALL', 'AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK'], description: 'Optional stock status filter' },
        limit: { type: 'NUMBER', description: 'Max items to return (default 30)' },
      },
    },
  },
  {
    name: 'listInventoryPurchases',
    description: 'Lists recent inventory purchase orders (GRNs) with supplier, total cost, payment status, and item counts.',
    parameters: {
      type: 'OBJECT',
      properties: {
        limit: { type: 'NUMBER', description: 'Max purchase orders to return (default 20)' },
      },
    },
  },
  {
    name: 'listWastageLogs',
    description: 'Lists recent ingredient wastage/spoilage entries with quantities, costs, and reasons.',
    parameters: {
      type: 'OBJECT',
      properties: {
        limit: { type: 'NUMBER', description: 'Max wastage logs to return (default 20)' },
      },
    },
  },
  {
    name: 'addIngredient',
    description: 'Prepares a confirmation preview to add a new raw ingredient to inventory. Call immediately when the user asks to create/add an ingredient.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Ingredient name (e.g., "Basmati Rice", "Paneer")' },
        unit: { type: 'STRING', description: 'Unit of measurement (e.g., kg, g, L, ml, pcs)' },
        current_stock: { type: 'NUMBER', description: 'Initial stock quantity (default 0)' },
        min_stock: { type: 'NUMBER', description: 'Minimum/buffer threshold for low-stock alerts (default 5)' },
        cost_per_unit: { type: 'NUMBER', description: 'Cost per unit in INR (default 0)' },
      },
      required: ['name', 'unit'],
    },
  },
  {
    name: 'editIngredient',
    description: 'Prepares a confirmation preview to edit an existing ingredient details (name, unit, min_stock, or cost_per_unit).',
    parameters: {
      type: 'OBJECT',
      properties: {
        ingredient_name_or_id: { type: 'STRING', description: 'Current ingredient name or UUID' },
        name: { type: 'STRING', description: 'New ingredient name' },
        unit: { type: 'STRING', description: 'New unit (e.g., kg, g, L, pcs)' },
        min_stock: { type: 'NUMBER', description: 'New minimum/buffer stock threshold' },
        cost_per_unit: { type: 'NUMBER', description: 'New cost per unit in INR' },
      },
      required: ['ingredient_name_or_id'],
    },
  },
  {
    name: 'deleteIngredient',
    description: 'Prepares a confirmation preview to deactivate/delete an ingredient from active inventory.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ingredient_name_or_id: { type: 'STRING', description: 'Ingredient name or UUID to delete' },
      },
      required: ['ingredient_name_or_id'],
    },
  },
  {
    name: 'logWastage',
    description: 'Prepares a confirmation preview to record ingredient wastage/spoilage and deduct it from stock.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ingredient_name_or_id: { type: 'STRING', description: 'Ingredient name or UUID' },
        quantity: { type: 'NUMBER', description: 'Wasted quantity (positive number)' },
        reason: { type: 'STRING', description: 'Wastage reason (e.g., Spoiled, Expired, Spillage, Overcooked)' },
      },
      required: ['ingredient_name_or_id', 'quantity', 'reason'],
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
