import { pool } from '@/lib/db';

export class ProductsService {
  static async listProducts(
    restaurantId: string,
    params: { search?: string; category?: string; status?: string; active_only?: boolean } = {}
  ) {
    const values: any[] = [restaurantId];
    const conditions = ['restaurant_id = $1'];

    if (params.active_only !== false) {
      conditions.push('is_active = true');
    }
    if (params.category) {
      values.push(params.category.trim());
      conditions.push(`LOWER(category) = LOWER($${values.length})`);
    }
    if (params.status) {
      values.push(params.status.trim().toUpperCase());
      conditions.push(`status = $${values.length}`);
    }
    if (params.search) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(`(name ILIKE $${values.length} OR category ILIKE $${values.length})`);
    }

    const res = await pool.query(
      `SELECT id, name, description, category, counter, price::numeric, status, stock_quantity, buffer_quantity, is_active
       FROM products
       WHERE ${conditions.join(' AND ')}
       ORDER BY name ASC
       LIMIT 100`,
      values
    );

    return res.rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description || '',
      category: r.category,
      counter: r.counter || '',
      price: Number(r.price),
      status: r.status,
      stock_quantity: Number(r.stock_quantity || 0),
      buffer_quantity: Number(r.buffer_quantity || 0),
      is_active: Boolean(r.is_active),
    }));
  }

  static async findProduct(restaurantId: string, idOrName: string) {
    const trimmed = idOrName.trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);

    const res = isUuid
      ? await pool.query(
          `SELECT id, name, description, category, counter, price::numeric, status, stock_quantity, buffer_quantity, is_active
           FROM products WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
          [trimmed, restaurantId]
        )
      : await pool.query(
          `SELECT id, name, description, category, counter, price::numeric, status, stock_quantity, buffer_quantity, is_active
           FROM products WHERE restaurant_id = $1 AND is_active = true AND LOWER(name) = LOWER($2)
           LIMIT 1`,
          [restaurantId, trimmed]
        );

    if (res.rows.length > 0) {
      const r = res.rows[0];
      return {
        id: r.id,
        name: r.name,
        description: r.description || '',
        category: r.category,
        counter: r.counter || '',
        price: Number(r.price),
        status: r.status,
        stock_quantity: Number(r.stock_quantity || 0),
        buffer_quantity: Number(r.buffer_quantity || 0),
        is_active: Boolean(r.is_active),
      };
    }

    if (!isUuid) {
      const fuzzy = await pool.query(
        `SELECT id, name, description, category, counter, price::numeric, status, stock_quantity, buffer_quantity, is_active
         FROM products WHERE restaurant_id = $1 AND is_active = true AND name ILIKE $2
         ORDER BY LENGTH(name) ASC LIMIT 1`,
        [restaurantId, `%${trimmed}%`]
      );
      if (fuzzy.rows.length > 0) {
        const r = fuzzy.rows[0];
        return {
          id: r.id,
          name: r.name,
          description: r.description || '',
          category: r.category,
          counter: r.counter || '',
          price: Number(r.price),
          status: r.status,
          stock_quantity: Number(r.stock_quantity || 0),
          buffer_quantity: Number(r.buffer_quantity || 0),
          is_active: Boolean(r.is_active),
        };
      }

      // Token-based fuzzy fallback (handles minor spelling variations like "SULAIMAN TEA" -> "Sulaimani Tea")
      const tokens = trimmed.split(/\s+/).filter((t) => t.length >= 3);
      if (tokens.length > 0) {
        const tokenConditions = tokens.map((_, idx) => `name ILIKE $${idx + 2}`);
        const tokenParams = [restaurantId, ...tokens.map((t) => `%${t.slice(0, Math.max(3, t.length - 1))}%`)];
        const tokenRes = await pool.query(
          `SELECT id, name, description, category, counter, price::numeric, status, stock_quantity, buffer_quantity, is_active
           FROM products WHERE restaurant_id = $1 AND is_active = true AND (${tokenConditions.join(' AND ')})
           ORDER BY LENGTH(name) ASC LIMIT 1`,
          tokenParams
        );
        if (tokenRes.rows.length > 0) {
          const r = tokenRes.rows[0];
          return {
            id: r.id,
            name: r.name,
            description: r.description || '',
            category: r.category,
            counter: r.counter || '',
            price: Number(r.price),
            status: r.status,
            stock_quantity: Number(r.stock_quantity || 0),
            buffer_quantity: Number(r.buffer_quantity || 0),
            is_active: Boolean(r.is_active),
          };
        }
      }
    }

    return null;
  }

  static async createProduct(
    restaurantId: string,
    data: {
      name: string;
      price: number;
      category?: string;
      counter?: string;
      description?: string;
      stock_quantity?: number;
      buffer_quantity?: number;
      status?: 'AVAILABLE' | 'LOW_STOCK' | 'OUT_OF_STOCK';
      is_active?: boolean;
    }
  ) {
    const cleanName = data.name.trim();
    const price = Number(data.price);
    if (!cleanName || Number.isNaN(price) || price < 0) {
      throw new Error('Valid product name and non-negative price are required.');
    }

    const stockQty = data.stock_quantity !== undefined ? Math.max(0, Number(data.stock_quantity)) : 0;
    const bufferQty = data.buffer_quantity !== undefined ? Math.max(0, Number(data.buffer_quantity)) : 5;
    const computedStatus =
      data.status || (stockQty <= 0 ? 'OUT_OF_STOCK' : stockQty <= bufferQty ? 'LOW_STOCK' : 'AVAILABLE');

    const res = await pool.query(
      `INSERT INTO products (restaurant_id, name, price, category, counter, description, stock_quantity, buffer_quantity, is_active, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, name, description, category, counter, price::numeric, stock_quantity, buffer_quantity, status, is_active`,
      [
        restaurantId,
        cleanName,
        price,
        data.category?.trim() || 'General',
        data.counter?.trim() || '',
        data.description?.trim() || '',
        stockQty,
        bufferQty,
        data.is_active !== false,
        computedStatus,
      ]
    );
    const r = res.rows[0];
    return {
      ...r,
      price: Number(r.price),
      stock_quantity: Number(r.stock_quantity || 0),
      buffer_quantity: Number(r.buffer_quantity || 0),
    };
  }

  static async updateProduct(
    restaurantId: string,
    productId: string,
    updates: {
      name?: string;
      description?: string;
      price?: number;
      category?: string;
      counter?: string;
      stock_quantity?: number;
      buffer_quantity?: number;
      status?: 'AVAILABLE' | 'LOW_STOCK' | 'OUT_OF_STOCK';
      is_active?: boolean;
    }
  ) {
    const sets: string[] = [];
    const values: any[] = [];

    if (updates.name !== undefined) {
      values.push(updates.name.trim());
      sets.push(`name = $${values.length}`);
    }
    if (updates.description !== undefined) {
      values.push(updates.description.trim());
      sets.push(`description = $${values.length}`);
    }
    if (updates.price !== undefined) {
      const numPrice = Number(updates.price);
      if (Number.isNaN(numPrice) || numPrice < 0) throw new Error('Price must be a valid non-negative number.');
      values.push(numPrice);
      sets.push(`price = $${values.length}`);
    }
    if (updates.category !== undefined) {
      values.push(updates.category.trim());
      sets.push(`category = $${values.length}`);
    }
    if (updates.counter !== undefined) {
      values.push(updates.counter.trim());
      sets.push(`counter = $${values.length}`);
    }
    if (updates.stock_quantity !== undefined) {
      const qty = Number(updates.stock_quantity);
      if (Number.isNaN(qty) || qty < 0) throw new Error('Stock quantity must be a valid non-negative number.');
      values.push(qty);
      sets.push(`stock_quantity = $${values.length}`);
    }
    if (updates.buffer_quantity !== undefined) {
      const buf = Number(updates.buffer_quantity);
      if (Number.isNaN(buf) || buf < 0) throw new Error('Buffer quantity must be a valid non-negative number.');
      values.push(buf);
      sets.push(`buffer_quantity = $${values.length}`);
    }
    if (updates.status !== undefined) {
      values.push(updates.status);
      sets.push(`status = $${values.length}`);
    }
    if (updates.is_active !== undefined) {
      values.push(Boolean(updates.is_active));
      sets.push(`is_active = $${values.length}`);
    }

    if (sets.length === 0) throw new Error('No update fields provided.');

    values.push(productId, restaurantId);
    const res = await pool.query(
      `UPDATE products
       SET ${sets.join(', ')}, updated_at = NOW()
       WHERE id = $${values.length - 1} AND restaurant_id = $${values.length}
       RETURNING id, name, description, category, counter, price::numeric, stock_quantity, buffer_quantity, status, is_active`,
      values
    );
    if (res.rows.length === 0) throw new Error('Product not found in this restaurant.');
    const r = res.rows[0];
    return {
      ...r,
      price: Number(r.price),
      stock_quantity: Number(r.stock_quantity || 0),
      buffer_quantity: Number(r.buffer_quantity || 0),
    };
  }

  /**
   * Soft-deletes ONLY the selected product (never touches categories, orders, or inventory).
   */
  static async deleteProduct(restaurantId: string, productId: string) {
    const res = await pool.query(
      `UPDATE products
       SET is_active = false, updated_at = NOW()
       WHERE id = $1 AND restaurant_id = $2
       RETURNING id, name, category`,
      [productId, restaurantId]
    );
    if (res.rows.length === 0) throw new Error('Product not found in this restaurant.');
    return res.rows[0];
  }
}

