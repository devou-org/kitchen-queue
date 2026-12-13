import { pool } from '@/lib/db';
import {
  getInventoryDashboardSummary,
  getInventoryItems,
  recordStockAdjustment,
} from '@/lib/inventory';

export async function getInventorySummary(restaurantId: string) {
  const [res, lowStockItemsRes, invDashboard, lowIng, outIng] = await Promise.all([
    pool.query(
      `SELECT 
         COUNT(*)::int as total_active_products,
         COUNT(*) FILTER (WHERE status = 'AVAILABLE')::int as available_count,
         COUNT(*) FILTER (WHERE status = 'LOW_STOCK')::int as low_stock_count,
         COUNT(*) FILTER (WHERE status = 'OUT_OF_STOCK')::int as out_of_stock_count
       FROM products
       WHERE restaurant_id = $1 AND is_active = true`,
      [restaurantId]
    ),
    pool.query(
      `SELECT id, name, category, price::numeric, stock_quantity, buffer_quantity, status
       FROM products
       WHERE restaurant_id = $1 AND is_active = true AND status IN ('LOW_STOCK', 'OUT_OF_STOCK')
       ORDER BY stock_quantity ASC
       LIMIT 20`,
      [restaurantId]
    ),
    getInventoryDashboardSummary(restaurantId).catch(() => null),
    getInventoryItems(restaurantId, { status: 'LOW_STOCK', is_active: true }).catch(() => []),
    getInventoryItems(restaurantId, { status: 'OUT_OF_STOCK', is_active: true }).catch(() => []),
  ]);

  const summary = res.rows[0];
  const totalIngredients = Number(invDashboard?.total_items ?? 0);
  const ingredientsLowStockCount = Number(invDashboard?.low_stock_count ?? lowIng.length);
  const ingredientsOutOfStockCount = Number(invDashboard?.out_of_stock_count ?? outIng.length);
  const ingredientsAvailableCount = Math.max(
    0,
    totalIngredients - ingredientsLowStockCount - ingredientsOutOfStockCount
  );

  const productOutOfStockCount = Number(summary.out_of_stock_count);
  const productLowStockCount = Number(summary.low_stock_count);

  return {
    // Raw Inventory Ingredients (Inventory module)
    total_ingredients: totalIngredients,
    total_stock_value: Number(invDashboard?.stock_value ?? 0),
    ingredients_available_count: ingredientsAvailableCount,
    ingredients_low_stock_count: ingredientsLowStockCount,
    ingredients_out_of_stock_count: ingredientsOutOfStockCount,
    low_or_out_of_stock_ingredients: [...outIng, ...lowIng].slice(0, 20).map((i: any) => ({
      name: i.name,
      unit: i.unit,
      current_stock: Number(i.current_stock),
      min_stock: Number(i.min_stock),
      category_name: i.category_name || 'Uncategorized',
      status: Number(i.current_stock) <= 0 ? 'OUT_OF_STOCK' : 'LOW_STOCK',
    })),

    // Menu Products Stock
    total_active_products: Number(summary.total_active_products),
    available_count: Number(summary.available_count),
    low_stock_count: productLowStockCount,
    out_of_stock_count: productOutOfStockCount,
    low_or_out_of_stock_items: lowStockItemsRes.rows.map(r => ({
      name: r.name,
      category: r.category,
      price: Number(r.price),
      stock_quantity: Number(r.stock_quantity),
      buffer_quantity: Number(r.buffer_quantity),
      status: r.status,
    })),

    // Combined totals
    combined_out_of_stock_count: ingredientsOutOfStockCount + productOutOfStockCount,
    combined_low_stock_count: ingredientsLowStockCount + productLowStockCount,
  };
}

export async function listLowStockIngredients(restaurantId: string) {
  const [low, out] = await Promise.all([
    getInventoryItems(restaurantId, { status: 'LOW_STOCK', is_active: true }),
    getInventoryItems(restaurantId, { status: 'OUT_OF_STOCK', is_active: true }),
  ]);

  const combined = [...out, ...low];
  return {
    total_needing_restock: combined.length,
    out_of_stock_count: out.length,
    low_stock_count: low.length,
    ingredients: combined.map((i) => ({
      id: i.id,
      name: i.name,
      unit: i.unit,
      current_stock: Number(i.current_stock),
      min_stock: Number(i.min_stock),
      category_name: i.category_name || 'Uncategorized',
      status: Number(i.current_stock) <= 0 ? 'OUT_OF_STOCK' : 'LOW_STOCK',
    })),
  };
}

export async function findIngredient(restaurantId: string, idOrName: string) {
  const items = await getInventoryItems(restaurantId, { is_active: true });
  const q = idOrName.trim().toLowerCase();
  return (
    items.find((i) => i.id === idOrName.trim()) ||
    items.find((i) => i.name.toLowerCase() === q) ||
    items.find((i) => i.name.toLowerCase().includes(q)) ||
    null
  );
}

export async function updateIngredientStock(restaurantId: string, itemId: string, newQuantity: number) {
  const qty = Number(newQuantity);
  if (Number.isNaN(qty) || qty < 0) {
    throw new Error('Stock quantity must be a valid non-negative number.');
  }
  return await recordStockAdjustment(restaurantId, {
    item_id: itemId,
    physical_stock: qty,
    reason: 'Updated via AI Assistant',
  });
}

