export const PRODUCTS_TOOLS_DECLARATIONS = [
  {
    name: 'listProducts',
    description: 'Lists menu products for the restaurant including item name, description, category, counter, price, stock_quantity, buffer_quantity, and status.',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Optional product name or category search' },
        category: { type: 'STRING', description: 'Optional category name' },
        status: { type: 'STRING', enum: ['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK'], description: 'Optional stock status filter' },
      },
    },
  },
  {
    name: 'createProduct',
    description: 'Prepares a preview to create a new menu product with name, price, category, counter, description, stock_quantity, buffer_quantity, and status. Requires explicit user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Product name' },
        price: { type: 'NUMBER', description: 'Product price in INR' },
        category: { type: 'STRING', description: 'Menu category (e.g., Mains, General, Beverages)' },
        counter: { type: 'STRING', description: 'Kitchen/prep counter name (e.g., main, Burger, Bev, curry)' },
        description: { type: 'STRING', description: 'Optional item description/subtitle' },
        stock_quantity: { type: 'NUMBER', description: 'Initial stock quantity' },
        buffer_quantity: { type: 'NUMBER', description: 'Low-stock buffer threshold (default 5)' },
        status: { type: 'STRING', enum: ['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK'], description: 'Availability status' },
        is_active: { type: 'BOOLEAN', description: 'Whether product is active (default true)' },
      },
      required: ['name', 'price'],
    },
  },
  {
    name: 'updateProduct',
    description: 'Prepares a preview to update any field of an existing menu product: name, description, category, counter, price, stock_quantity, buffer_quantity, status, or is_active. Requires explicit user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        product_name_or_id: { type: 'STRING', description: 'Existing product name or UUID' },
        name: { type: 'STRING', description: 'New product name' },
        description: { type: 'STRING', description: 'New item description' },
        category: { type: 'STRING', description: 'New category' },
        counter: { type: 'STRING', description: 'New kitchen/prep counter (e.g., main, Burger, Bev, curry, rice)' },
        price: { type: 'NUMBER', description: 'New price in INR' },
        stock_quantity: { type: 'NUMBER', description: 'New absolute stock quantity (e.g., for "increment stock to 100", pass 100)' },
        stock_delta: { type: 'NUMBER', description: 'Optional relative stock adjustment (e.g., 10 to add 10, -5 to subtract 5) when user says "increment/increase by 10" or "reduce by 5"' },
        buffer_quantity: { type: 'NUMBER', description: 'New low-stock buffer quantity' },
        status: { type: 'STRING', enum: ['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK'], description: 'New stock status' },
        is_active: { type: 'BOOLEAN', description: 'New active status' },
      },
      required: ['product_name_or_id'],
    },
  },
  {
    name: 'deleteProduct',
    description: 'Prepares a strict safety confirmation to delete a single menu product. Never deletes without explicit user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        product_name_or_id: { type: 'STRING', description: 'Product name or UUID to delete' },
      },
      required: ['product_name_or_id'],
    },
  },
  {
    name: 'listCategories',
    description: 'Lists all menu categories for the restaurant in display order.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'createCategory',
    description: 'Prepares a preview to create a new menu category (e.g., Korean, Desserts, Beverages). Requires explicit user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'New category name' },
      },
      required: ['name'],
    },
  },
  {
    name: 'deleteCategory',
    description: 'Prepares a strict safety confirmation to delete a menu category (reassigns any products in it to General). Requires explicit user confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        category_name_or_id: { type: 'STRING', description: 'Category name or UUID to delete' },
      },
      required: ['category_name_or_id'],
    },
  },
];
