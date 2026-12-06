import { Pool } from 'pg';

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export default function sql(strings: TemplateStringsArray, ...values: any[]) {
  const text = strings.reduce((prev, curr, i) => prev + '$' + i + curr);
  return pool.query(text, values).then(res => res.rows);
}
export { sql };

// ============================================
// RESTAURANT & MODULE QUERIES
// ============================================

async function runAutoMigration(sqlConnection: any) {
  try {
    await sqlConnection`
      ALTER TABLE restaurants 
      ADD COLUMN IF NOT EXISTS menu_title VARCHAR(200) DEFAULT 'Today''s Specials',
      ADD COLUMN IF NOT EXISTS menu_description TEXT DEFAULT 'Hand-curated coastal delicacies prepared with traditional recipes.',
      ADD COLUMN IF NOT EXISTS billing_period VARCHAR(20) DEFAULT 'MONTHLY',
      ADD COLUMN IF NOT EXISTS timezone VARCHAR(50) DEFAULT 'Asia/Kolkata',
      ADD COLUMN IF NOT EXISTS opening_time TIME DEFAULT '09:00:00',
      ADD COLUMN IF NOT EXISTS closing_time TIME DEFAULT '22:00:00',
      ADD COLUMN IF NOT EXISTS rollover_time TIME DEFAULT '00:00:00',
      ADD COLUMN IF NOT EXISTS gst_type VARCHAR(20) DEFAULT 'NONE',
      ADD COLUMN IF NOT EXISTS gst_number VARCHAR(20),
      ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5,2) DEFAULT 5.00,
      ADD COLUMN IF NOT EXISTS custom_subscription_charge DECIMAL(10,2) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS custom_otp_charge DECIMAL(10,2) DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS country VARCHAR(100) DEFAULT 'India',
      ADD COLUMN IF NOT EXISTS country_code VARCHAR(10) DEFAULT 'IN',
      ADD COLUMN IF NOT EXISTS state VARCHAR(100) DEFAULT 'Kerala',
      ADD COLUMN IF NOT EXISTS state_code VARCHAR(20) DEFAULT 'KL',
      ADD COLUMN IF NOT EXISTS district VARCHAR(100) DEFAULT 'Kannur',
      ADD COLUMN IF NOT EXISTS city VARCHAR(150) DEFAULT 'Thalassery',
      ADD COLUMN IF NOT EXISTS latitude DECIMAL(10,7) DEFAULT 11.7750435,
      ADD COLUMN IF NOT EXISTS longitude DECIMAL(10,7) DEFAULT 75.496864,
      ADD COLUMN IF NOT EXISTS kitchen_mode VARCHAR(20) DEFAULT 'KOT',
      ADD COLUMN IF NOT EXISTS bill_printer_name VARCHAR(255) DEFAULT 'POS-80C',
      ADD COLUMN IF NOT EXISTS bill_printer_type VARCHAR(50) DEFAULT 'DEFAULT',
      ADD COLUMN IF NOT EXISTS bill_printer_address VARCHAR(255);
    `;
    await sqlConnection`
      ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12,2),
      ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(12,2),
      ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5,2),
      ADD COLUMN IF NOT EXISTS gst_type VARCHAR(20) DEFAULT 'NONE',
      ADD COLUMN IF NOT EXISTS payment_method VARCHAR(255),
      ADD COLUMN IF NOT EXISTS payment_split JSONB,
      ADD COLUMN IF NOT EXISTS order_type VARCHAR(50) DEFAULT 'DINE_IN',
      ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12,2) DEFAULT 0,
      ADD COLUMN IF NOT EXISTS loyalty_reward_id VARCHAR(100),
      ADD COLUMN IF NOT EXISTS served_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
      ALTER TABLE orders ALTER COLUMN payment_method TYPE VARCHAR(255);
    `;
    await sqlConnection`
      ALTER TABLE order_items
      ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
      ADD COLUMN IF NOT EXISTS counter VARCHAR(100),
      ADD COLUMN IF NOT EXISTS prepared_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS ready_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS served_at TIMESTAMPTZ;
      DROP INDEX IF EXISTS ux_order_items_order_product;
      CREATE INDEX IF NOT EXISTS idx_order_items_order_product ON order_items(order_id, product_id);
      CREATE INDEX IF NOT EXISTS idx_order_items_counter_status ON order_items(order_id, counter, status);
      CREATE UNIQUE INDEX IF NOT EXISTS ux_loyalty_order_tx_type 
      ON loyalty_transactions (order_id, transaction_type) 
      WHERE order_id IS NOT NULL AND transaction_type IN ('EARN_POINTS', 'REVERSAL_REFUND', 'REFUND_REDEEM_POINTS', 'REFUND_REDEEM_VISIT');

      ALTER TABLE products
      ADD COLUMN IF NOT EXISTS has_customizations BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS variants JSONB DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS customization_groups JSONB DEFAULT '[]'::jsonb;

      ALTER TABLE order_items
      ADD COLUMN IF NOT EXISTS selected_variant JSONB DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS selected_customizations JSONB DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS customization_summary TEXT DEFAULT NULL;

      CREATE INDEX IF NOT EXISTS idx_products_has_customizations 
      ON products(restaurant_id, has_customizations) 
      WHERE has_customizations = TRUE;
    `;
    await sqlConnection`
      INSERT INTO gemini_request_config (request_type, max_output_tokens)
      VALUES ('BUSINESS_ANALYST_CHAT', 10000)
      ON CONFLICT (request_type) DO UPDATE SET max_output_tokens = 10000;
    `;
    await sqlConnection`
      UPDATE gemini_config
      SET model = 'gemini-3.5-flash-lite',
          rpm_limit = 15,
          rpd_limit = 1500,
          updated_at = CURRENT_TIMESTAMP;
    `;
    await sqlConnection`
      CREATE TABLE IF NOT EXISTS ai_chat_sessions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          title VARCHAR(255) NOT NULL DEFAULT 'Business Analysis Chat',
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await sqlConnection`
      CREATE TABLE IF NOT EXISTS ai_chat_messages (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          session_id UUID NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          role VARCHAR(20) NOT NULL,
          content TEXT NOT NULL,
          tool_calls JSONB NULL,
          tool_results JSONB NULL,
          tokens_used INTEGER DEFAULT 0,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await sqlConnection`
      CREATE TABLE IF NOT EXISTS restaurant_tables (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          table_number VARCHAR(50) NOT NULL,
          capacity INT NOT NULL DEFAULT 4,
          status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
          qr_code_url TEXT NULL,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, table_number)
      );
    `;
    await sqlConnection`
      ALTER TABLE restaurant_tables
      ADD COLUMN IF NOT EXISTS merged_into_table_id UUID REFERENCES restaurant_tables(id) ON DELETE SET NULL;
    `;
    await sqlConnection`
      CREATE INDEX IF NOT EXISTS idx_restaurant_tables_merged_into 
      ON restaurant_tables(restaurant_id, merged_into_table_id) 
      WHERE merged_into_table_id IS NOT NULL;
    `;
    await sqlConnection`
      CREATE TABLE IF NOT EXISTS table_sessions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          table_id UUID NOT NULL REFERENCES restaurant_tables(id) ON DELETE CASCADE,
          started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ended_at TIMESTAMPTZ,
          party_size INT,
          status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await sqlConnection`
      CREATE INDEX IF NOT EXISTS idx_table_sessions_restaurant_date ON table_sessions(restaurant_id, started_at);
      CREATE INDEX IF NOT EXISTS idx_table_sessions_table ON table_sessions(table_id, started_at);
    `;
    await sqlConnection`
      ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS table_id UUID REFERENCES restaurant_tables(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS table_session_id UUID REFERENCES table_sessions(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS pending_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      ADD COLUMN IF NOT EXISTS preparing_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS ready_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
    `;
    await sqlConnection`
      CREATE INDEX IF NOT EXISTS idx_orders_table_session ON orders(table_session_id);
    `;
    await sqlConnection`
      CREATE TABLE IF NOT EXISTS print_jobs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          order_id UUID NULL,
          ticket_number INT,
          counter_name VARCHAR(100),
          printer_name VARCHAR(100) DEFAULT 'POS-80C',
          raw_base64 TEXT NOT NULL,
          status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          printed_at TIMESTAMPTZ NULL
      );
      CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs(restaurant_id, status, created_at);

      CREATE TABLE IF NOT EXISTS print_agent_heartbeats (
          restaurant_id UUID PRIMARY KEY REFERENCES restaurants(id) ON DELETE CASCADE,
          printer_name VARCHAR(100) DEFAULT 'POS-80C',
          ip_address VARCHAR(100),
          last_heartbeat TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await sqlConnection`
      CREATE TABLE IF NOT EXISTS counters (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name VARCHAR(100) NOT NULL,
          code VARCHAR(50) NULL,
          display_order INT DEFAULT 0,
          is_active BOOLEAN DEFAULT true,
          printer_name VARCHAR(100) DEFAULT 'POS-80C',
          printer_type VARCHAR(50) DEFAULT 'DEFAULT',
          printer_address VARCHAR(200) NULL,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE counters
      ADD COLUMN IF NOT EXISTS code VARCHAR(50) NULL,
      ADD COLUMN IF NOT EXISTS display_order INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true,
      ADD COLUMN IF NOT EXISTS printer_name VARCHAR(100) DEFAULT 'POS-80C',
      ADD COLUMN IF NOT EXISTS printer_type VARCHAR(50) DEFAULT 'DEFAULT',
      ADD COLUMN IF NOT EXISTS printer_address VARCHAR(200) NULL;

      ALTER TABLE products
      ADD COLUMN IF NOT EXISTS counter VARCHAR(255);
    `;
    // Inventory tables
    await sqlConnection`
      CREATE TABLE IF NOT EXISTS inventory_categories (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name VARCHAR(100) NOT NULL,
          description TEXT,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, name)
      );
      CREATE TABLE IF NOT EXISTS inventory_units (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name VARCHAR(50) NOT NULL,
          short_code VARCHAR(20) NOT NULL,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, short_code)
      );
      CREATE TABLE IF NOT EXISTS suppliers (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name VARCHAR(150) NOT NULL,
          contact_person VARCHAR(100),
          phone VARCHAR(30),
          email VARCHAR(150),
          address TEXT,
          gst_number VARCHAR(30),
          outstanding_balance NUMERIC(12,2) DEFAULT 0.00,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS inventory_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name VARCHAR(150) NOT NULL,
          category_id UUID REFERENCES inventory_categories(id) ON DELETE SET NULL,
          unit VARCHAR(20) NOT NULL DEFAULT 'kg',
          current_stock NUMERIC(12,3) NOT NULL DEFAULT 0.000,
          min_stock NUMERIC(12,3) NOT NULL DEFAULT 0.000,
          max_stock NUMERIC(12,3) NULL,
          cost_per_unit NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
          storage_location VARCHAR(100),
          track_batches BOOLEAN DEFAULT false,
          track_expiry BOOLEAN DEFAULT false,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_inventory_items_rest ON inventory_items(restaurant_id);
      CREATE INDEX IF NOT EXISTS idx_inventory_items_stock ON inventory_items(restaurant_id, current_stock, min_stock);

      CREATE TABLE IF NOT EXISTS inventory_batches (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
          batch_number VARCHAR(100) NOT NULL,
          initial_quantity NUMERIC(12,3) NOT NULL,
          current_quantity NUMERIC(12,3) NOT NULL,
          cost_per_unit NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          expiry_date DATE NULL,
          received_date DATE NOT NULL DEFAULT CURRENT_DATE,
          supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
          status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_inventory_batches_item ON inventory_batches(item_id, status);

      CREATE TABLE IF NOT EXISTS stock_movements (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
          batch_id UUID REFERENCES inventory_batches(id) ON DELETE SET NULL,
          movement_type VARCHAR(30) NOT NULL,
          quantity NUMERIC(12,3) NOT NULL,
          balance_after NUMERIC(12,3) NOT NULL,
          unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          total_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          reference_type VARCHAR(50),
          reference_id VARCHAR(100),
          reason TEXT,
          notes TEXT,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_stock_movements_item ON stock_movements(item_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS purchase_orders (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
          po_number VARCHAR(100) NOT NULL,
          invoice_number VARCHAR(100),
          received_date DATE NOT NULL DEFAULT CURRENT_DATE,
          status VARCHAR(30) NOT NULL DEFAULT 'RECEIVED',
          subtotal NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          payment_status VARCHAR(30) NOT NULL DEFAULT 'UNPAID',
          notes TEXT,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS purchase_order_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
          item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
          quantity NUMERIC(12,3) NOT NULL,
          unit VARCHAR(20) NOT NULL,
          unit_price NUMERIC(12,2) NOT NULL,
          tax_rate NUMERIC(5,2) DEFAULT 0.00,
          total_price NUMERIC(12,2) NOT NULL,
          batch_number VARCHAR(100),
          expiry_date DATE
      );

      CREATE TABLE IF NOT EXISTS wastages (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
          batch_id UUID REFERENCES inventory_batches(id) ON DELETE SET NULL,
          quantity NUMERIC(12,3) NOT NULL,
          unit VARCHAR(20) NOT NULL,
          unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          total_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          reason VARCHAR(50) NOT NULL,
          notes TEXT,
          logged_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_wastages_rest ON wastages(restaurant_id, logged_at DESC);

      CREATE TABLE IF NOT EXISTS stock_adjustments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
          system_stock NUMERIC(12,3) NOT NULL,
          physical_stock NUMERIC(12,3) NOT NULL,
          adjusted_quantity NUMERIC(12,3) NOT NULL,
          reason TEXT NOT NULL,
          adjusted_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS recipes (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
          instructions TEXT,
          yield_servings INT NOT NULL DEFAULT 1,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, product_id)
      );
      CREATE TABLE IF NOT EXISTS recipe_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
          item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
          quantity NUMERIC(12,3) NOT NULL,
          unit VARCHAR(20) NOT NULL,
          notes TEXT,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_recipe_items_recipe ON recipe_items(recipe_id);

      CREATE TABLE IF NOT EXISTS loyalty_settings (
        restaurant_id UUID PRIMARY KEY REFERENCES restaurants(id) ON DELETE CASCADE,
        is_enabled BOOLEAN DEFAULT true,
        points_earning_rate DECIMAL(10, 4) DEFAULT 0.1000,
        points_redemption_rate_points INT DEFAULT 100,
        points_redemption_rate_amount DECIMAL(10, 2) DEFAULT 50.00,
        points_expiry_type VARCHAR(50) DEFAULT 'NEVER',
        points_expiry_days INT DEFAULT 365,
        min_order_amount DECIMAL(10, 2) DEFAULT 0.00,
        visit_milestone_count INT DEFAULT 5,
        visit_reward_type VARCHAR(50) DEFAULT 'DISCOUNT_AMOUNT',
        visit_reward_value VARCHAR(255) DEFAULT '100',
        loyalty_mode VARCHAR(50) DEFAULT 'POINTS',
        punch_card_reward_type VARCHAR(50) DEFAULT 'FREE_ITEM',
        punch_card_reward_value VARCHAR(255) DEFAULT '100',
        punch_card_product_id UUID,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      ALTER TABLE loyalty_settings ADD COLUMN IF NOT EXISTS loyalty_mode VARCHAR(50) DEFAULT 'POINTS';
      ALTER TABLE loyalty_settings ADD COLUMN IF NOT EXISTS punch_card_reward_type VARCHAR(50) DEFAULT 'FREE_ITEM';
      ALTER TABLE loyalty_settings ADD COLUMN IF NOT EXISTS punch_card_reward_value VARCHAR(255) DEFAULT '100';
      ALTER TABLE loyalty_settings ADD COLUMN IF NOT EXISTS punch_card_product_id UUID;

      CREATE TABLE IF NOT EXISTS loyalty_rewards (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        points_required INT NOT NULL,
        reward_type VARCHAR(50) NOT NULL,
        discount_value DECIMAL(10, 2) DEFAULT 0.00,
        selected_product_ids JSONB DEFAULT '[]'::jsonb,
        min_purchase_amount DECIMAL(10, 2) DEFAULT 0.00,
        valid_until TIMESTAMP WITH TIME ZONE,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS customer_loyalty (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        points_balance DECIMAL(10, 2) DEFAULT 0.00,
        total_points_earned DECIMAL(10, 2) DEFAULT 0.00,
        total_points_redeemed DECIMAL(10, 2) DEFAULT 0.00,
        total_visits INT DEFAULT 0,
        visit_progress INT DEFAULT 0,
        rewards_unlocked INT DEFAULT 0,
        total_spent DECIMAL(10, 2) DEFAULT 0.00,
        last_visit_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        CONSTRAINT unique_customer_restaurant_loyalty UNIQUE (restaurant_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS loyalty_transactions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        customer_loyalty_id UUID NOT NULL REFERENCES customer_loyalty(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
        reward_id UUID REFERENCES loyalty_rewards(id) ON DELETE SET NULL,
        transaction_type VARCHAR(50) NOT NULL,
        points_delta DECIMAL(10, 2) DEFAULT 0.00,
        visit_delta INT DEFAULT 0,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS roles (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name VARCHAR(100) NOT NULL,
          description TEXT,
          permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
          is_default BOOLEAN DEFAULT false,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, name)
      );

      ALTER TABLE roles
      ADD COLUMN IF NOT EXISTS default_order_status VARCHAR(30) DEFAULT 'PREPARING';

      ALTER TABLE staffs
      ADD COLUMN IF NOT EXISTS role_id UUID REFERENCES roles(id) ON DELETE SET NULL;

      ALTER TABLE admins
      ADD COLUMN IF NOT EXISTS name VARCHAR(100);

      ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS discount_amount NUMERIC DEFAULT 0;

      ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_key;
      DROP INDEX IF EXISTS categories_name_key;

      ALTER TABLE products
      ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;

      ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS running_duration_seconds INTEGER;

      CREATE TABLE IF NOT EXISTS system_updates (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          version_tag VARCHAR(50) NULL,
          title VARCHAR(200) NOT NULL,
          description TEXT NOT NULL,
          learn_more_url TEXT NULL,
          is_published BOOLEAN DEFAULT true,
          published_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_system_updates_published ON system_updates(is_published, published_at DESC);

      CREATE TABLE IF NOT EXISTS email_logs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          recipient_email VARCHAR(255) NOT NULL,
          subject VARCHAR(255) NOT NULL,
          template_type VARCHAR(100) NOT NULL,
          status VARCHAR(50) NOT NULL,
          provider VARCHAR(50) NOT NULL,
          provider_message_id VARCHAR(255),
          error_message TEXT,
          metadata JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS auth_verification_tokens (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          email VARCHAR(255) NOT NULL,
          token VARCHAR(255) NOT NULL,
          token_type VARCHAR(50) NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          is_used BOOLEAN DEFAULT false,
          used_at TIMESTAMPTZ DEFAULT NULL,
          created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE admins
      ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ DEFAULT NULL;

      ALTER TABLE restaurants
      ADD COLUMN IF NOT EXISTS selected_product VARCHAR(50) DEFAULT 'POS',
      ADD COLUMN IF NOT EXISTS is_trial BOOLEAN DEFAULT false,
      ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ DEFAULT NULL,
      ADD COLUMN IF NOT EXISTS custom_plan_price DECIMAL(10, 2) DEFAULT NULL;
    `;
    console.log("Auto-migrated menu, GST, tables, counters, inventory, roles, admins, and loyalty schema successfully!");
  } catch (err) {
    console.error("Auto-migration failed:", err);
  }
}

export async function getRestaurantBySlug(slug: string) {
  try {
    const rows = await sql`SELECT id, name, slug, logo_url, phone, address, primary_color, secondary_color, menu_layout, menu_title, menu_description, billing_tier, billing_model, billing_status, billing_start_date, billing_end_date, billing_period, timezone, opening_time, closing_time, rollover_time, gst_type, gst_number, gst_rate, custom_subscription_charge, custom_otp_charge, monthly_ai_credits, custom_ai_credits, country, country_code, state, state_code, district, city, latitude, longitude, kitchen_mode, selected_product, is_trial, trial_ends_at, custom_plan_price FROM restaurants WHERE slug = ${slug} LIMIT 1`;
    return rows[0] || null;
  } catch (error: any) {
    if (error.message?.includes('column') || error.message?.includes('does not exist')) {
      console.log("Missing menu columns detected in getRestaurantBySlug. Attempting auto-migration...");
      await runAutoMigration(sql);
      try {
        const rows = await sql`SELECT id, name, slug, logo_url, phone, address, primary_color, secondary_color, menu_layout, menu_title, menu_description, billing_tier, billing_model, billing_status, billing_start_date, billing_end_date, billing_period, kitchen_mode FROM restaurants WHERE slug = ${slug} LIMIT 1`;
        return rows[0] || null;
      } catch (retryError) {
        const rows = await sql`SELECT id, name, slug, logo_url, phone, address, primary_color, secondary_color, menu_layout, billing_tier, billing_model, billing_status, billing_start_date, billing_end_date, kitchen_mode FROM restaurants WHERE slug = ${slug} LIMIT 1`;
        if (rows[0]) {
          rows[0].menu_title = "Today's Specials";
          rows[0].menu_description = "Hand-curated coastal delicacies prepared with traditional recipes.";
          rows[0].billing_period = "MONTHLY";
        }
        return rows[0] || null;
      }
    }
    throw error;
  }
}


export async function getRestaurantModules(restaurantId: string) {
  const rows = await sql`
    SELECT module_name, is_enabled 
    FROM restaurant_modules 
    WHERE restaurant_id = ${restaurantId}
    ORDER BY module_name ASC
  `;
  return rows;
}

// ============================================
// SUPER ADMIN: RESTAURANT CRUD
// ============================================

export async function getAllRestaurants() {
  try {
    const rows = await sql`
      SELECT 
        r.id, r.name, r.slug, r.phone, r.address, r.logo_url, r.primary_color, r.secondary_color, r.menu_layout, r.menu_title, r.menu_description, r.kitchen_mode, r.created_at,
        r.billing_tier, r.billing_model, r.billing_status, r.billing_start_date, r.billing_end_date, r.gst_type, r.gst_number, r.gst_rate, r.custom_subscription_charge, r.custom_otp_charge,
        COUNT(DISTINCT o.id) FILTER (WHERE o.created_at > NOW() - INTERVAL '30 days') as orders_30d,
        COUNT(DISTINCT p.id) FILTER (WHERE p.is_active = true) as active_products
      FROM restaurants r
      LEFT JOIN orders o ON o.restaurant_id = r.id
      LEFT JOIN products p ON p.restaurant_id = r.id
      GROUP BY r.id, r.name, r.slug, r.phone, r.address, r.logo_url, r.primary_color, r.secondary_color, r.menu_layout, r.menu_title, r.menu_description, r.kitchen_mode, r.created_at, r.billing_tier, r.billing_model, r.billing_status, r.billing_start_date, r.billing_end_date, r.gst_type, r.gst_number, r.gst_rate, r.custom_subscription_charge, r.custom_otp_charge
      ORDER BY r.created_at DESC
    `;
    return rows;
  } catch (error: any) {
    if (error.message?.includes('column') || error.message?.includes('does not exist')) {
      console.log("Missing menu columns detected in getAllRestaurants. Attempting auto-migration...");
      await runAutoMigration(sql);
      try {
        const rows = await sql`
          SELECT 
            r.id, r.name, r.slug, r.phone, r.address, r.logo_url, r.primary_color, r.secondary_color, r.menu_layout, r.menu_title, r.menu_description, r.kitchen_mode, r.created_at,
            r.billing_tier, r.billing_model, r.billing_status, r.billing_start_date, r.billing_end_date,
            COUNT(DISTINCT o.id) FILTER (WHERE o.created_at > NOW() - INTERVAL '30 days') as orders_30d,
            COUNT(DISTINCT p.id) FILTER (WHERE p.is_active = true) as active_products
          FROM restaurants r
          LEFT JOIN orders o ON o.restaurant_id = r.id
          LEFT JOIN products p ON p.restaurant_id = r.id
          GROUP BY r.id, r.name, r.slug, r.phone, r.address, r.logo_url, r.primary_color, r.secondary_color, r.menu_layout, r.menu_title, r.menu_description, r.kitchen_mode, r.created_at, r.billing_tier, r.billing_model, r.billing_status, r.billing_start_date, r.billing_end_date
          ORDER BY r.created_at DESC
        `;
        return rows;
      } catch (retryError) {
        const rows = await sql`
          SELECT 
            r.id, r.name, r.slug, r.phone, r.address, r.logo_url, r.primary_color, r.secondary_color, r.menu_layout, r.kitchen_mode, r.created_at,
            r.billing_tier, r.billing_model, r.billing_status, r.billing_start_date, r.billing_end_date,
            COUNT(DISTINCT o.id) FILTER (WHERE o.created_at > NOW() - INTERVAL '30 days') as orders_30d,
            COUNT(DISTINCT p.id) FILTER (WHERE p.is_active = true) as active_products
          FROM restaurants r
          LEFT JOIN orders o ON o.restaurant_id = r.id
          LEFT JOIN products p ON p.restaurant_id = r.id
          GROUP BY r.id, r.name, r.slug, r.phone, r.address, r.logo_url, r.primary_color, r.secondary_color, r.menu_layout, r.kitchen_mode, r.created_at, r.billing_tier, r.billing_model, r.billing_status, r.billing_start_date, r.billing_end_date
          ORDER BY r.created_at DESC
        `;
        return rows.map((r: any) => ({
          ...r,
          menu_title: "Today's Specials",
          menu_description: "Hand-curated coastal delicacies prepared with traditional recipes."
        }));
      }
    }
    throw error;
  }
}


export async function getRestaurantById(id: string) {
  try {
    const rows = await sql`
      SELECT id, name, slug, phone, address, logo_url, primary_color, secondary_color, menu_layout, menu_title, menu_description, created_at, updated_at, billing_tier, billing_model, billing_status, billing_start_date, billing_end_date, billing_period, gst_type, gst_number, gst_rate, custom_subscription_charge, custom_otp_charge, monthly_ai_credits, custom_ai_credits, country, country_code, state, state_code, district, city, latitude, longitude, timezone, opening_time, closing_time, rollover_time, kitchen_mode, selected_product, is_trial, trial_ends_at, custom_plan_price
      FROM restaurants WHERE id = ${id} LIMIT 1
    `;
    return rows[0] || null;
  } catch (error: any) {
    if (error.message?.includes('column') || error.message?.includes('does not exist')) {
      console.log("Missing menu columns detected in getRestaurantById. Attempting auto-migration...");
      await runAutoMigration(sql);
      try {
        const rows = await sql`
          SELECT id, name, slug, phone, address, logo_url, primary_color, secondary_color, menu_layout, menu_title, menu_description, created_at, updated_at, billing_tier, billing_model, billing_status, billing_start_date, billing_end_date, billing_period, kitchen_mode
          FROM restaurants WHERE id = ${id} LIMIT 1
        `;
        return rows[0] || null;
      } catch (retryError) {
        const rows = await sql`
          SELECT id, name, slug, phone, address, logo_url, primary_color, secondary_color, menu_layout, created_at, updated_at, billing_tier, billing_model, billing_status, billing_start_date, billing_end_date, kitchen_mode
          FROM restaurants WHERE id = ${id} LIMIT 1
        `;
        if (rows[0]) {
          rows[0].menu_title = "Today's Specials";
          rows[0].menu_description = "Hand-curated coastal delicacies prepared with traditional recipes.";
          rows[0].billing_period = "MONTHLY";
        }
        return rows[0] || null;
      }
    }
    throw error;
  }
}


export async function createRestaurant(data: {
  name: string;
  slug: string;
  phone?: string;
  address?: string;
  logo_url?: string;
  primary_color?: string;
  secondary_color?: string;
  menu_layout?: string;
  menu_title?: string;
  menu_description?: string;
  timezone?: string;
  opening_time?: string;
  closing_time?: string;
  rollover_time?: string;
  gst_type?: string;
  gst_number?: string;
  gst_rate?: number;
  modules?: string[];
}) {
  let restaurant: any = null;
  try {
    const secondaryColor = (data.secondary_color && data.secondary_color.toUpperCase() !== '#EC7951') ? data.secondary_color : '#ffffff';
    const rows = await sql`
      INSERT INTO restaurants (name, slug, phone, address, logo_url, primary_color, secondary_color, menu_layout, menu_title, menu_description, timezone, opening_time, closing_time, rollover_time, gst_type, gst_number, gst_rate)
      VALUES (${data.name}, ${data.slug}, ${data.phone || null}, ${data.address || null}, ${data.logo_url || null}, ${data.primary_color || null}, ${secondaryColor}, ${data.menu_layout || 'LIST'}, ${data.menu_title || 'Today\'s Specials'}, ${data.menu_description || 'Hand-curated coastal delicacies prepared with traditional recipes.'}, ${data.timezone || 'Asia/Kolkata'}, ${data.opening_time || '09:00:00'}, ${data.closing_time || '22:00:00'}, ${data.rollover_time || '00:00:00'}, ${data.gst_type || 'NONE'}, ${data.gst_number || null}, ${data.gst_rate || 5.00})
      RETURNING *
    `;
    restaurant = rows[0];
  } catch (error: any) {
    if (error.message?.includes('column') || error.message?.includes('does not exist')) {
      console.log("Missing menu columns detected in createRestaurant. Attempting auto-migration...");
      await runAutoMigration(sql);
      const secondaryColor = (data.secondary_color && data.secondary_color.toUpperCase() !== '#EC7951') ? data.secondary_color : '#ffffff';
      try {
        const rows = await sql`
          INSERT INTO restaurants (name, slug, phone, address, logo_url, primary_color, secondary_color, menu_layout, menu_title, menu_description)
          VALUES (${data.name}, ${data.slug}, ${data.phone || null}, ${data.address || null}, ${data.logo_url || null}, ${data.primary_color || null}, ${secondaryColor}, ${data.menu_layout || 'LIST'}, ${data.menu_title || 'Today\'s Specials'}, ${data.menu_description || 'Hand-curated coastal delicacies prepared with traditional recipes.'})
          RETURNING *
        `;
        restaurant = rows[0];
      } catch (retryError) {
        // Safe fallback without custom columns
        const rows = await sql`
          INSERT INTO restaurants (name, slug, phone, address, logo_url, primary_color, secondary_color, menu_layout)
          VALUES (${data.name}, ${data.slug}, ${data.phone || null}, ${data.address || null}, ${data.logo_url || null}, ${data.primary_color || null}, ${secondaryColor}, ${data.menu_layout || 'LIST'})
          RETURNING *
        `;
        restaurant = rows[0];
        if (restaurant) {
          restaurant.menu_title = "Today's Specials";
          restaurant.menu_description = "Hand-curated coastal delicacies prepared with traditional recipes.";
        }
      }
    } else {
      throw error;
    }
  }

  // Seed default modules for the new restaurant
  const ALL_MODULES = [
    'DIGITAL_MENU',
    'ONLINE_ORDERING',
    'TABLE_MANAGEMENT',
    'QUEUE_MANAGEMENT',
    'INVENTORY',
    'ANALYTICS',
    'REPORTS',
    'LOYALTY_PROGRAM',
    'FINANCE_MANAGEMENT',
  ];
  const defaultEnabledModules = ['DIGITAL_MENU', 'ONLINE_ORDERING', 'TABLE_MANAGEMENT', 'QUEUE_MANAGEMENT', 'LOYALTY_PROGRAM'];
  const enabledModules = data.modules || defaultEnabledModules;

  for (const mod of ALL_MODULES) {
    await sql`
      INSERT INTO restaurant_modules (restaurant_id, module_name, is_enabled)
      VALUES (${restaurant.id}, ${mod}, ${enabledModules.includes(mod)})
      ON CONFLICT (restaurant_id, module_name) DO NOTHING
    `;
  }

  // Create queue state for the new restaurant
  await sql`
    INSERT INTO queue_state (restaurant_id, current_queue_number, last_served_number)
    VALUES (${restaurant.id}, 1, 0)
    ON CONFLICT (restaurant_id) DO NOTHING
  `;

  // Seed default queue statuses: Pending, Seated, Cancelled
  const defaultQueueStatuses = [
    { status: 'PENDING', color: '#f59e0b', priority: 1 },
    { status: 'SEATED', color: '#10b981', priority: 2 },
    { status: 'CANCELLED', color: '#ef4444', priority: 3 },
  ];
  for (const qs of defaultQueueStatuses) {
    await sql`
      INSERT INTO queue_status (restaurant_id, possible_queue_status, color, priority)
      VALUES (${restaurant.id}, ${qs.status}, ${qs.color}, ${qs.priority})
      ON CONFLICT (restaurant_id, possible_queue_status) DO NOTHING
    `;
  }

  return restaurant;
}

export async function updateRestaurant(id: string, data: {
  name?: string;
  slug?: string;
  phone?: string | null;
  address?: string | null;
  logo_url?: string | null;
  primary_color?: string | null;
  secondary_color?: string | null;
  menu_layout?: string | null;
  menu_title?: string | null;
  menu_description?: string | null;
  billing_tier?: string;
  billing_model?: string;
  billing_status?: string;
  billing_end_date?: string | null;
  billing_period?: string;
  timezone?: string | null;
  opening_time?: string | null;
  closing_time?: string | null;
  rollover_time?: string | null;
  gst_type?: string | null;
  gst_number?: string | null;
  gst_rate?: number | null;
  custom_subscription_charge?: number | null;
  custom_otp_charge?: number | null;
  monthly_ai_credits?: number | null;
  custom_ai_credits?: number | null;
  country?: string | null;
  country_code?: string | null;
  state?: string | null;
  state_code?: string | null;
  district?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  kitchen_mode?: 'KOT' | 'KDS' | string | null;
  selected_product?: string | null;
  is_trial?: boolean | null;
  trial_ends_at?: string | null;
  custom_plan_price?: number | null;
}) {
  try {
    const effectivePlanPrice = data.custom_plan_price !== undefined ? data.custom_plan_price : data.custom_subscription_charge;
    const rows = await sql`
      UPDATE restaurants SET
        name = COALESCE(${data.name ?? null}, name),
        slug = COALESCE(${data.slug ?? null}, slug),
        phone = COALESCE(${data.phone ?? null}, phone),
        address = COALESCE(${data.address ?? null}, address),
        logo_url = COALESCE(${data.logo_url ?? null}, logo_url),
        primary_color = COALESCE(${data.primary_color ?? null}, primary_color),
        secondary_color = COALESCE(${data.secondary_color ?? null}, secondary_color),
        menu_layout = COALESCE(${data.menu_layout ?? null}, menu_layout),
        menu_title = COALESCE(${data.menu_title ?? null}, menu_title),
        menu_description = COALESCE(${data.menu_description ?? null}, menu_description),
        billing_tier = COALESCE(${data.billing_tier ?? null}, billing_tier),
        billing_model = COALESCE(${data.billing_model ?? null}, billing_model),
        billing_status = COALESCE(${data.billing_status ?? null}, billing_status),
        billing_end_date = COALESCE(${data.billing_end_date ?? null}, billing_end_date),
        billing_period = COALESCE(${data.billing_period ?? null}, billing_period),
        timezone = COALESCE(${data.timezone ?? null}, timezone),
        opening_time = COALESCE(${data.opening_time ?? null}, opening_time),
        closing_time = COALESCE(${data.closing_time ?? null}, closing_time),
        rollover_time = COALESCE(${data.rollover_time ?? null}, rollover_time),
        gst_type = COALESCE(${data.gst_type ?? null}, gst_type),
        gst_number = COALESCE(${data.gst_number ?? null}, gst_number),
        gst_rate = COALESCE(${data.gst_rate ?? null}, gst_rate),
        custom_subscription_charge = CASE WHEN ${data.custom_subscription_charge !== undefined} THEN ${data.custom_subscription_charge ?? null} ELSE custom_subscription_charge END,
        custom_plan_price = CASE WHEN ${effectivePlanPrice !== undefined} THEN ${effectivePlanPrice ?? null} ELSE custom_plan_price END,
        custom_otp_charge = CASE WHEN ${data.custom_otp_charge !== undefined} THEN ${data.custom_otp_charge ?? null} ELSE custom_otp_charge END,
        monthly_ai_credits = CASE WHEN ${data.monthly_ai_credits !== undefined} THEN ${data.monthly_ai_credits ?? 10} ELSE monthly_ai_credits END,
        custom_ai_credits = CASE WHEN ${data.custom_ai_credits !== undefined} THEN ${data.custom_ai_credits ?? null} ELSE custom_ai_credits END,
        country = COALESCE(${data.country ?? null}, country),
        country_code = COALESCE(${data.country_code ?? null}, country_code),
        state = COALESCE(${data.state ?? null}, state),
        state_code = COALESCE(${data.state_code ?? null}, state_code),
        district = COALESCE(${data.district ?? null}, district),
        city = COALESCE(${data.city ?? null}, city),
        latitude = CASE WHEN ${data.latitude !== undefined} THEN ${data.latitude ?? null} ELSE latitude END,
        longitude = CASE WHEN ${data.longitude !== undefined} THEN ${data.longitude ?? null} ELSE longitude END,
        kitchen_mode = COALESCE(${data.kitchen_mode ?? null}, kitchen_mode),
        selected_product = COALESCE(${data.selected_product ?? null}, selected_product),
        is_trial = CASE WHEN ${data.is_trial !== undefined} THEN ${data.is_trial ?? false} ELSE is_trial END,
        trial_ends_at = CASE WHEN ${data.trial_ends_at !== undefined} THEN ${data.trial_ends_at ?? null} ELSE trial_ends_at END,
        updated_at = NOW()
      WHERE id = ${id}
      RETURNING *
    `;
    return rows[0] || null;
  } catch (error: any) {
    if (error.message?.includes('column') || error.message?.includes('does not exist')) {
      console.log("Missing menu columns detected in updateRestaurant. Attempting auto-migration...");
      await runAutoMigration(sql);
      try {
        const rows = await sql`
          UPDATE restaurants SET
            name = COALESCE(${data.name ?? null}, name),
            slug = COALESCE(${data.slug ?? null}, slug),
            phone = COALESCE(${data.phone ?? null}, phone),
            address = COALESCE(${data.address ?? null}, address),
            logo_url = COALESCE(${data.logo_url ?? null}, logo_url),
            primary_color = COALESCE(${data.primary_color ?? null}, primary_color),
            secondary_color = COALESCE(${data.secondary_color ?? null}, secondary_color),
            menu_layout = COALESCE(${data.menu_layout ?? null}, menu_layout),
            menu_title = COALESCE(${data.menu_title ?? null}, menu_title),
            menu_description = COALESCE(${data.menu_description ?? null}, menu_description),
            updated_at = NOW()
          WHERE id = ${id}
          RETURNING *
        `;
        return rows[0] || null;
      } catch (retryError) {
        // Fallback update without custom columns
        const rows = await sql`
          UPDATE restaurants SET
            name = COALESCE(${data.name ?? null}, name),
            slug = COALESCE(${data.slug ?? null}, slug),
            phone = COALESCE(${data.phone ?? null}, phone),
            address = COALESCE(${data.address ?? null}, address),
            logo_url = COALESCE(${data.logo_url ?? null}, logo_url),
            primary_color = COALESCE(${data.primary_color ?? null}, primary_color),
            secondary_color = COALESCE(${data.secondary_color ?? null}, secondary_color),
            menu_layout = COALESCE(${data.menu_layout ?? null}, menu_layout),
            updated_at = NOW()
          WHERE id = ${id}
          RETURNING *
        `;
        const res = rows[0] || null;
        if (res) {
          res.menu_title = "Today's Specials";
          res.menu_description = "Hand-curated coastal delicacies prepared with traditional recipes.";
        }
        return res;
      }
    }
    throw error;
  }
}

export async function deleteRestaurant(id: string) {
  await sql`DELETE FROM restaurants WHERE id = ${id}`;
}

export async function updateRestaurantBillPrinter(restaurantId: string, data: {
  bill_printer_name: string;
  bill_printer_type?: string;
  bill_printer_address?: string | null;
}) {
  const rows = await sql`
    UPDATE restaurants SET
      bill_printer_name = ${data.bill_printer_name || 'POS-80C'},
      bill_printer_type = ${data.bill_printer_type || 'DEFAULT'},
      bill_printer_address = ${data.bill_printer_address || null},
      updated_at = NOW()
    WHERE id = ${restaurantId}
    RETURNING id, name, bill_printer_name, bill_printer_type, bill_printer_address
  `;
  return rows[0] || null;
}

// ============================================
// SUPER ADMIN: MODULE MANAGEMENT
// ============================================

export async function getRestaurantWithModules(id: string) {
  const restaurant = await getRestaurantById(id);
  if (!restaurant) return null;
  const modules = await getRestaurantModules(id);
  return { ...restaurant, modules };
}

export async function setRestaurantModule(restaurantId: string, moduleName: string, isEnabled: boolean) {
  await sql`
    INSERT INTO restaurant_modules (restaurant_id, module_name, is_enabled)
    VALUES (${restaurantId}, ${moduleName}, ${isEnabled})
    ON CONFLICT (restaurant_id, module_name)
    DO UPDATE SET is_enabled = ${isEnabled}, updated_at = NOW()
  `;
}

export async function setAllRestaurantModules(restaurantId: string, modules: { module_name: string; is_enabled: boolean }[]) {
  for (const mod of modules) {
    await setRestaurantModule(restaurantId, mod.module_name, mod.is_enabled);
  }
}

// ============================================
// PRODUCT QUERIES
// ============================================

export async function getProducts(restaurantId: string, activeOnly = true) {
  const rows = await sql`
    SELECT * FROM products 
    WHERE restaurant_id = ${restaurantId} AND is_active = ${activeOnly}
    ORDER BY
      CASE status
        WHEN 'AVAILABLE' THEN 1
        WHEN 'LOW_STOCK' THEN 2
        WHEN 'OUT_OF_STOCK' THEN 3
        ELSE 4
      END ASC,
      CASE WHEN COALESCE(sort_order, 0) > 0 THEN 0 ELSE 1 END ASC,
      COALESCE(sort_order, 0) ASC,
      created_at DESC
  `;
  return rows;
}

export async function updateProductSequence(restaurantId: string, orderedProductIds: string[]) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let i = 0; i < orderedProductIds.length; i++) {
      await client.query(
        `UPDATE products SET sort_order = $1, updated_at = NOW() WHERE id = $2 AND restaurant_id = $3`,
        [(i + 1) * 10, orderedProductIds[i], restaurantId]
      );
    }
    await client.query('COMMIT');

    const updated = await getProducts(restaurantId, true);
    return { success: true, products: updated };
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error('❌ Error updating product sequence:', err);
    return { success: false, error: err.message || 'Failed to update product sequence' };
  } finally {
    client.release();
  }
}

export async function getProductById(restaurantId: string, id: string) {
  const rows = await sql`
    SELECT * FROM products WHERE restaurant_id = ${restaurantId} AND id = ${id} LIMIT 1
  `;
  return rows[0] || null;
}

export async function createProduct(data: {
  restaurant_id: string;
  name: string;
  description: string;
  price: number;
  image_url: string;
  stock_quantity: number;
  buffer_quantity: number;
  status: string;
  category: string;
  dietary_preference?: string;
  counter?: string;
  has_customizations?: boolean;
  variants?: any[];
  customization_groups?: any[];
}) {
  const rows = await sql`
    INSERT INTO products (
      restaurant_id, name, description, price, image_url, stock_quantity, buffer_quantity, status, category, dietary_preference, counter,
      has_customizations, variants, customization_groups, sort_order
    )
    VALUES (
      ${data.restaurant_id}, ${data.name}, ${data.description}, ${data.price}, ${data.image_url}, 
      ${data.stock_quantity}, ${data.buffer_quantity}, ${data.status}, ${data.category}, ${data.dietary_preference || 'NON_VEG'}, ${data.counter || null},
      ${Boolean(data.has_customizations)},
      ${JSON.stringify(data.variants || [])}::jsonb,
      ${JSON.stringify(data.customization_groups || [])}::jsonb,
      COALESCE((SELECT MAX(sort_order) FROM products WHERE restaurant_id = ${data.restaurant_id}), 0) + 10
    )
    RETURNING *
  `;

  if (data.category && data.category.trim()) {
    try {
      await sql`
        INSERT INTO categories (restaurant_id, name, sort_order)
        VALUES (${data.restaurant_id}, ${data.category.trim()}, COALESCE((SELECT MAX(sort_order) FROM categories WHERE restaurant_id = ${data.restaurant_id}), 0) + 10)
        ON CONFLICT (restaurant_id, name) DO NOTHING
      `;
    } catch (_) { }
  }

  return rows[0];
}

export async function updateProduct(restaurantId: string, id: string, data: Partial<{
  name: string;
  description: string;
  price: number;
  image_url: string;
  stock_quantity: number;
  buffer_quantity: number;
  status: string;
  category: string;
  is_active: boolean;
  dietary_preference: string;
  counter: string;
  has_customizations: boolean;
  variants: any[];
  customization_groups: any[];
}>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Acquire an explicit row-level lock
    await client.query(
      `SELECT id FROM products WHERE restaurant_id = $1 AND id = $2 FOR UPDATE`,
      [restaurantId, id]
    );

    // 2. Perform the update
    const result = await client.query(
      `
      UPDATE products SET
        name = COALESCE($1, name),
        description = COALESCE($2, description),
        price = COALESCE($3, price),
        image_url = COALESCE($4, image_url),
        stock_quantity = COALESCE($5, stock_quantity),
        buffer_quantity = COALESCE($6, buffer_quantity),
        status = COALESCE($7, status),
        category = COALESCE($8, category),
        is_active = COALESCE($9, is_active),
        dietary_preference = COALESCE($10, dietary_preference),
        counter = COALESCE($13, counter),
        has_customizations = COALESCE($14, has_customizations),
        variants = CASE WHEN $15::text IS NOT NULL THEN $15::jsonb ELSE variants END,
        customization_groups = CASE WHEN $16::text IS NOT NULL THEN $16::jsonb ELSE customization_groups END,
        updated_at = NOW()
      WHERE restaurant_id = $11 AND id = $12
      RETURNING *
      `,
      [
        data.name ?? null, data.description ?? null, data.price ?? null, data.image_url ?? null,
        data.stock_quantity ?? null, data.buffer_quantity ?? null, data.status ?? null,
        data.category ?? null, data.is_active ?? null, data.dietary_preference ?? null,
        restaurantId, id, data.counter ?? null,
        data.has_customizations !== undefined ? data.has_customizations : null,
        data.variants !== undefined ? JSON.stringify(data.variants) : null,
        data.customization_groups !== undefined ? JSON.stringify(data.customization_groups) : null
      ]
    );

    if (data.category && data.category.trim()) {
      try {
        await client.query(`
          INSERT INTO categories (restaurant_id, name, sort_order)
          VALUES ($1, $2, COALESCE((SELECT MAX(sort_order) FROM categories WHERE restaurant_id = $1), 0) + 10)
          ON CONFLICT (restaurant_id, name) DO NOTHING
        `, [restaurantId, data.category.trim()]);
      } catch (_) { }
    }

    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function softDeleteProduct(restaurantId: string, id: string) {
  await sql`UPDATE products SET is_active = false, updated_at = NOW() WHERE restaurant_id = ${restaurantId} AND id = ${id}`;
}

// ============================================
// ORDER QUERIES
// ============================================

export async function getOrders(restaurantId: string, filters: {
  status?: string;
  status_in?: string;
  date_from?: string;
  date_to?: string;
  phone?: string;
  payment_method?: string;
  order_type?: string;
  search?: string;
  sort?: 'ASC' | 'DESC';
  page?: number;
  per_page?: number;
} = {}) {
  const { page = 1, per_page = 50, sort = 'ASC' } = filters;
  const offset = (page - 1) * per_page;
  const localTimezone = 'Asia/Kolkata';

  const normalizeOrderRows = (rows: any[]) => {
    return rows.map((r: any) => {
      if (r.payment_split && typeof r.payment_split === 'object') {
        const sum = (Number(r.payment_split.CASH) || 0) + (Number(r.payment_split.UPI) || 0) + (Number(r.payment_split.CARD) || 0);
        if (sum > 0) {
          return { ...r, total_price: sum };
        }
      }
      return r;
    });
  };

  if (filters.date_from && filters.date_to) {
    if (filters.status) {
      if (sort === 'DESC') {
        return normalizeOrderRows(await sql`
          SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
          FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND (o.status = ${filters.status} OR (${filters.status} = 'CLOSED' AND o.status = 'PAID')) 
            AND o.business_date >= ${filters.date_from}::date
            AND o.business_date <= ${filters.date_to}::date
          ORDER BY o.business_date DESC,
                   o.created_at DESC,
                   o.ticket_number DESC
          LIMIT ${per_page} OFFSET ${offset}
        `);
      }
      return normalizeOrderRows(await sql`
        SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
        FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND (o.status = ${filters.status} OR (${filters.status} = 'CLOSED' AND o.status = 'PAID')) 
          AND o.business_date >= ${filters.date_from}::date
          AND o.business_date <= ${filters.date_to}::date
        ORDER BY o.business_date ASC,
                 o.created_at ASC,
                 o.ticket_number ASC
        LIMIT ${per_page} OFFSET ${offset}
      `);
    } else if (filters.status_in) {
      const statuses = filters.status_in.split(',');
      if (sort === 'DESC') {
        return normalizeOrderRows(await sql`
          SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
          FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND o.status = ANY(${statuses})
            AND o.business_date >= ${filters.date_from}::date
            AND o.business_date <= ${filters.date_to}::date
          ORDER BY o.business_date DESC,
                   o.created_at DESC,
                   o.ticket_number DESC
          LIMIT ${per_page} OFFSET ${offset}
        `);
      }
      return normalizeOrderRows(await sql`
        SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
        FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND o.status = ANY(${statuses})
          AND o.business_date >= ${filters.date_from}::date
          AND o.business_date <= ${filters.date_to}::date
        ORDER BY o.business_date ASC,
                 o.created_at ASC,
                 o.ticket_number ASC
        LIMIT ${per_page} OFFSET ${offset}
      `);
    } else {
      if (sort === 'DESC') {
        return normalizeOrderRows(await sql`
          SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
          FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND o.business_date >= ${filters.date_from}::date
            AND o.business_date <= ${filters.date_to}::date
          ORDER BY o.business_date DESC,
                   o.created_at DESC,
                   o.ticket_number DESC
          LIMIT ${per_page} OFFSET ${offset}
        `);
      }
      return normalizeOrderRows(await sql`
        SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
        FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND o.business_date >= ${filters.date_from}::date
          AND o.business_date <= ${filters.date_to}::date
        ORDER BY o.business_date ASC,
                 o.created_at ASC,
                 o.ticket_number ASC
        LIMIT ${per_page} OFFSET ${offset}
      `);
    }
  }

  if (filters.status) {
    if (sort === 'DESC') {
      return normalizeOrderRows(await sql`
        SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
        FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND (o.status = ${filters.status} OR (${filters.status} = 'CLOSED' AND o.status = 'PAID'))
        ORDER BY o.created_at DESC LIMIT ${per_page} OFFSET ${offset}
      `);
    }
    return normalizeOrderRows(await sql`
      SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
      FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND (o.status = ${filters.status} OR (${filters.status} = 'CLOSED' AND o.status = 'PAID'))
      ORDER BY o.created_at ASC LIMIT ${per_page} OFFSET ${offset}
    `);
  }

  if (filters.status_in) {
    const statuses = filters.status_in.split(',');
    if (sort === 'DESC') {
      return normalizeOrderRows(await sql`
          SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
          FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND o.status = ANY(${statuses})
          ORDER BY o.created_at DESC LIMIT ${per_page} OFFSET ${offset}
        `);
    }
    return normalizeOrderRows(await sql`
        SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
        FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar) AND o.status = ANY(${statuses})
        ORDER BY o.created_at ASC LIMIT ${per_page} OFFSET ${offset}
      `);
  }

  if (sort === 'DESC') {
    return normalizeOrderRows(await sql`
      SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
      FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar)
      ORDER BY o.created_at DESC LIMIT ${per_page} OFFSET ${offset}
    `);
  }
  return normalizeOrderRows(await sql`
    SELECT o.*, s.name as staff_name, (SELECT json_agg(json_build_object('id', oi.id, 'product_id', oi.product_id, 'quantity', oi.quantity, 'price_at_purchase', oi.price_at_purchase, 'product_name', p.name, 'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 'status', COALESCE(oi.status, 'PENDING'), 'prepared_at', oi.prepared_at, 'ready_at', oi.ready_at, 'notes', oi.notes, 'selected_variant', oi.selected_variant, 'selected_customizations', oi.selected_customizations, 'customization_summary', oi.customization_summary) ORDER BY oi.id) FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) as items
    FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id JOIN restaurants r ON r.id = o.restaurant_id WHERE o.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR o.payment_method = ${filters.payment_method || null}::varchar OR o.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (o.payment_split IS NOT NULL AND jsonb_typeof(o.payment_split) = 'object' AND (o.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR o.order_type = ${filters.order_type || null}::varchar)
    ORDER BY o.created_at ASC LIMIT ${per_page} OFFSET ${offset}
  `);
}

export async function getOrderStats(restaurantId: string, filters: {
  status?: string;
  status_in?: string;
  date_from?: string;
  date_to?: string;
  phone?: string;
  payment_method?: string;
  order_type?: string;
  search?: string;
} = {}) {
  const localTimezone = 'Asia/Kolkata';

  if (filters.date_from && filters.date_to) {
    if (filters.status) {
      return await sql`
        SELECT 
          COUNT(*)::int as total_orders,
          COUNT(*) FILTER (WHERE is_paid = true AND status != 'CANCELLED')::int as paid_orders,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED'), 0) as total_revenue,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0) as total_paid_revenue,
          COALESCE(SUM(subtotal) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_subtotal,
          COALESCE(SUM(gst_amount) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_revenue,
          COALESCE(SUM(
            (CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END) * COALESCE(NULLIF(orders.gst_rate, 0), NULLIF(r.gst_rate, 0), 5) / 100
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'NONE'), 0) as total_none_revenue
        FROM orders JOIN restaurants r ON r.id = orders.restaurant_id WHERE orders.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR orders.payment_method = ${filters.payment_method || null}::varchar OR orders.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (orders.payment_split IS NOT NULL AND jsonb_typeof(orders.payment_split) = 'object' AND (orders.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR orders.order_type = ${filters.order_type || null}::varchar) AND status = ${filters.status}
          AND orders.business_date >= ${filters.date_from}::date
          AND orders.business_date <= ${filters.date_to}::date
      `;
    } else if (filters.status_in) {
      const statuses = filters.status_in.split(',');
      return await sql`
        SELECT 
          COUNT(*)::int as total_orders,
          COUNT(*) FILTER (WHERE is_paid = true AND status != 'CANCELLED')::int as paid_orders,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED'), 0) as total_revenue,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0) as total_paid_revenue,
          COALESCE(SUM(subtotal) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_subtotal,
          COALESCE(SUM(gst_amount) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_revenue,
          COALESCE(SUM(
            (CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END) * COALESCE(NULLIF(orders.gst_rate, 0), NULLIF(r.gst_rate, 0), 5) / 100
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'NONE'), 0) as total_none_revenue
        FROM orders JOIN restaurants r ON r.id = orders.restaurant_id WHERE orders.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR orders.payment_method = ${filters.payment_method || null}::varchar OR orders.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (orders.payment_split IS NOT NULL AND jsonb_typeof(orders.payment_split) = 'object' AND (orders.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR orders.order_type = ${filters.order_type || null}::varchar) AND status = ANY(${statuses})
          AND orders.business_date >= ${filters.date_from}::date
          AND orders.business_date <= ${filters.date_to}::date
      `;
    } else {
      return await sql`
        SELECT 
          COUNT(*)::int as total_orders,
          COUNT(*) FILTER (WHERE is_paid = true AND status != 'CANCELLED')::int as paid_orders,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED'), 0) as total_revenue,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0) as total_paid_revenue,
          COALESCE(SUM(subtotal) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_subtotal,
          COALESCE(SUM(gst_amount) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_revenue,
          COALESCE(SUM(
            (CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END) * COALESCE(NULLIF(orders.gst_rate, 0), NULLIF(r.gst_rate, 0), 5) / 100
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'NONE'), 0) as total_none_revenue
        FROM orders JOIN restaurants r ON r.id = orders.restaurant_id WHERE orders.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR orders.payment_method = ${filters.payment_method || null}::varchar OR orders.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (orders.payment_split IS NOT NULL AND jsonb_typeof(orders.payment_split) = 'object' AND (orders.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR orders.order_type = ${filters.order_type || null}::varchar) AND orders.business_date >= ${filters.date_from}::date
          AND orders.business_date <= ${filters.date_to}::date
      `;
    }
  }

  if (filters.status) {
    return await sql`
      SELECT 
          COUNT(*)::int as total_orders,
          COUNT(*) FILTER (WHERE is_paid = true AND status != 'CANCELLED')::int as paid_orders,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED'), 0) as total_revenue,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0) as total_paid_revenue,
          COALESCE(SUM(subtotal) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_subtotal,
          COALESCE(SUM(gst_amount) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_revenue,
          COALESCE(SUM(
            (CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END) * COALESCE(NULLIF(orders.gst_rate, 0), NULLIF(r.gst_rate, 0), 5) / 100
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'NONE'), 0) as total_none_revenue
        FROM orders JOIN restaurants r ON r.id = orders.restaurant_id WHERE orders.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR orders.payment_method = ${filters.payment_method || null}::varchar OR orders.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (orders.payment_split IS NOT NULL AND jsonb_typeof(orders.payment_split) = 'object' AND (orders.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR orders.order_type = ${filters.order_type || null}::varchar) AND (orders.status = ${filters.status} OR (${filters.status} = 'CLOSED' AND orders.status = 'PAID'))
    `;
  }

  if (filters.status_in) {
    const statuses = filters.status_in.split(',');
    return await sql`
      SELECT 
          COUNT(*)::int as total_orders,
          COUNT(*) FILTER (WHERE is_paid = true AND status != 'CANCELLED')::int as paid_orders,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED'), 0) as total_revenue,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0) as total_paid_revenue,
          COALESCE(SUM(subtotal) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_subtotal,
          COALESCE(SUM(gst_amount) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_revenue,
          COALESCE(SUM(
            (CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END) * COALESCE(NULLIF(orders.gst_rate, 0), NULLIF(r.gst_rate, 0), 5) / 100
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'NONE'), 0) as total_none_revenue
        FROM orders JOIN restaurants r ON r.id = orders.restaurant_id WHERE orders.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR orders.payment_method = ${filters.payment_method || null}::varchar OR orders.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (orders.payment_split IS NOT NULL AND jsonb_typeof(orders.payment_split) = 'object' AND (orders.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR orders.order_type = ${filters.order_type || null}::varchar) AND status = ANY(${statuses})
    `;
  }

  return await sql`
    SELECT 
          COUNT(*)::int as total_orders,
          COUNT(*) FILTER (WHERE is_paid = true AND status != 'CANCELLED')::int as paid_orders,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED'), 0) as total_revenue,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0) as total_paid_revenue,
          COALESCE(SUM(subtotal) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_subtotal,
          COALESCE(SUM(gst_amount) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'REGULAR'), 0) as total_regular_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_revenue,
          COALESCE(SUM(
            (CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END) * COALESCE(NULLIF(orders.gst_rate, 0), NULLIF(r.gst_rate, 0), 5) / 100
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'COMPOSITION'), 0) as total_composition_gst,
          COALESCE(SUM(
            CASE 
              WHEN orders.payment_split IS NOT NULL 
                AND jsonb_typeof(orders.payment_split) = 'object' 
                AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
              THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
              ELSE orders.total_price
            END
          ) FILTER (WHERE status != 'CANCELLED' AND COALESCE(NULLIF(orders.gst_type, 'NONE'), r.gst_type, 'NONE') = 'NONE'), 0) as total_none_revenue
        FROM orders JOIN restaurants r ON r.id = orders.restaurant_id WHERE orders.restaurant_id = ${restaurantId} AND (${filters.payment_method || null}::varchar IS NULL OR orders.payment_method = ${filters.payment_method || null}::varchar OR orders.payment_method ILIKE '%' || ${filters.payment_method || null}::varchar || '%' OR (orders.payment_split IS NOT NULL AND jsonb_typeof(orders.payment_split) = 'object' AND (orders.payment_split->>${filters.payment_method || ''})::numeric > 0)) AND (${filters.order_type || null}::varchar IS NULL OR orders.order_type = ${filters.order_type || null}::varchar)
  `;
}

export async function getOrderById(restaurantId: string, id: string) {
  const rows = await sql`
    WITH active_ranks AS (
       SELECT
         o.id as order_id,
         ROW_NUMBER() OVER (
           ORDER BY o.created_at ASC, o.ticket_number ASC
         )::integer as pos
       FROM orders o
       WHERE o.restaurant_id = ${restaurantId} 
         AND o.status = 'PENDING'
         AND o.business_date = (SELECT DATE((CURRENT_TIMESTAMP AT TIME ZONE timezone) - rollover_time::interval) FROM restaurants WHERE id = o.restaurant_id)
    )
    SELECT o.*, s.name as staff_name, 
      COALESCE(ar.pos, 0) as queue_position,
      json_agg(json_build_object(
        'id', oi.id, 
        'product_id', oi.product_id, 
        'quantity', oi.quantity, 
        'price_at_purchase', oi.price_at_purchase,
        'product_name', p.name, 
        'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'),
        'status', COALESCE(oi.status, 'PENDING'),
        'prepared_at', oi.prepared_at,
        'ready_at', oi.ready_at,
        'product_image', p.image_url,
        'notes', oi.notes,
        'selected_variant', oi.selected_variant,
        'selected_customizations', oi.selected_customizations,
        'customization_summary', oi.customization_summary
      ) ORDER BY oi.id) as items
    FROM orders o 
    LEFT JOIN staffs s ON s.id = o.staff_id
    LEFT JOIN active_ranks ar ON ar.order_id = o.id
    LEFT JOIN order_items oi ON oi.order_id = o.id
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE o.restaurant_id = ${restaurantId} AND o.id = ${id}
    GROUP BY o.id, ar.pos, s.name
    LIMIT 1
  `;
  return rows[0] || null;
}

export async function getOrderByTicket(restaurantId: string, ticket_number: number) {
  const rows = await sql`
    WITH active_ranks AS (
       SELECT
         o.id as order_id,
         ROW_NUMBER() OVER (
           ORDER BY o.created_at ASC, o.ticket_number ASC
         )::integer as pos
       FROM orders o
       WHERE o.restaurant_id = ${restaurantId} 
         AND o.status = 'PENDING'
         AND o.business_date = (SELECT DATE((CURRENT_TIMESTAMP AT TIME ZONE timezone) - rollover_time::interval) FROM restaurants WHERE id = o.restaurant_id)
    )
    SELECT o.*, s.name as staff_name, 
      COALESCE(ar.pos, 0) as queue_position,
      json_agg(json_build_object(
        'id', oi.id, 
        'product_id', oi.product_id, 
        'quantity', oi.quantity, 
        'price_at_purchase', oi.price_at_purchase,
        'product_name', p.name, 
        'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'),
        'status', COALESCE(oi.status, 'PENDING'),
        'prepared_at', oi.prepared_at,
        'ready_at', oi.ready_at,
        'product_image', p.image_url,
        'notes', oi.notes,
        'selected_variant', oi.selected_variant,
        'selected_customizations', oi.selected_customizations,
        'customization_summary', oi.customization_summary
      ) ORDER BY oi.id) as items
    FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id
    LEFT JOIN active_ranks ar ON ar.order_id = o.id
    LEFT JOIN order_items oi ON oi.order_id = o.id
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE o.restaurant_id = ${restaurantId} AND o.ticket_number = ${ticket_number}
    GROUP BY o.id, ar.pos, s.name
    ORDER BY o.created_at DESC
    LIMIT 1
  `;
  return rows[0] || null;
}

export async function getOrdersByPhone(restaurantId: string, phone: string) {
  const rows = await sql`
    WITH active_ranks AS (
       SELECT
         o.id as order_id,
         ROW_NUMBER() OVER (
           ORDER BY o.created_at ASC, o.ticket_number ASC
         )::integer as pos
       FROM orders o
       WHERE o.restaurant_id = ${restaurantId} 
         AND o.status = 'PENDING'
         AND o.business_date = (SELECT DATE((CURRENT_TIMESTAMP AT TIME ZONE timezone) - rollover_time::interval) FROM restaurants WHERE id = o.restaurant_id)
    )
    SELECT q.id, q.token_number as ticket_number, q.created_at, q.queue_type,
      o.id as order_id, o.is_paid, o.total_price,
      COALESCE(o.status, qs.possible_queue_status) as status,
      qs.color as status_color,
      u.name as customer_name,
      COALESCE(ar.pos, 0) as queue_position,
      (
        SELECT json_agg(json_build_object(
          'id', oi.id, 
          'product_id', oi.product_id,
          'quantity', oi.quantity, 
          'price_at_purchase', oi.price_at_purchase,
          'product_name', p.name, 
          'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'),
          'status', COALESCE(oi.status, 'PENDING'),
          'prepared_at', oi.prepared_at,
          'ready_at', oi.ready_at,
          'notes', oi.notes,
          'selected_variant', oi.selected_variant,
          'selected_customizations', oi.selected_customizations,
          'customization_summary', oi.customization_summary
        ) ORDER BY oi.id) 
        FROM order_items oi 
        LEFT JOIN products p ON p.id = oi.product_id 
        WHERE oi.order_id = o.id
      ) as items
    FROM queues q
    JOIN users u ON u.id = q.user_id
    JOIN queue_status qs ON qs.id = q.queue_status_id
    LEFT JOIN orders o ON o.queue_id = q.id
    LEFT JOIN active_ranks ar ON ar.order_id = o.id
    WHERE q.restaurant_id = ${restaurantId} AND u.phone = ${phone} AND q.queue_type = 'ORDER'
    ORDER BY q.created_at DESC
    LIMIT 20
  `;
  return rows;
}

export async function getOrdersByPhonePaginated(restaurantId: string, phone: string, page: number = 1, limit: number = 20) {
  const offset = (page - 1) * limit;
  const cleanPhone = phone.replace(/\D/g, '').slice(-10);

  const countRows = await sql`
    SELECT COUNT(*)::integer as total
    FROM orders o
    WHERE o.restaurant_id = ${restaurantId}
      AND (
        o.phone = ${phone}
        OR o.phone = ${'+91' + cleanPhone}
        OR o.phone = ${cleanPhone}
        OR RIGHT(REGEXP_REPLACE(COALESCE(o.phone, ''), '\D', '', 'g'), 10) = ${cleanPhone}
      )
  `;
  const total = countRows[0]?.total || 0;

  const rows = await sql`
    SELECT 
      o.id,
      o.queue_id,
      o.ticket_number, 
      o.created_at, 
      o.total_price,
      o.status,
      o.table_number,
      o.order_type,
      o.customer_name,
      o.phone,
      (
        SELECT COUNT(oi.id)
        FROM order_items oi 
        WHERE oi.order_id = o.id
      )::integer as item_count,
      (
        SELECT json_agg(
          json_build_object(
            'id', oi.id,
            'product_id', oi.product_id,
            'quantity', oi.quantity,
            'price_at_purchase', oi.price_at_purchase,
            'status', oi.status,
            'product_name', p.name,
            'notes', oi.notes,
            'selected_variant', oi.selected_variant,
            'selected_customizations', oi.selected_customizations,
            'customization_summary', oi.customization_summary
          )
        )
        FROM order_items oi
        LEFT JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = o.id
      ) as items
    FROM orders o
    WHERE o.restaurant_id = ${restaurantId}
      AND (
        o.phone = ${phone}
        OR o.phone = ${'+91' + cleanPhone}
        OR o.phone = ${cleanPhone}
        OR RIGHT(REGEXP_REPLACE(COALESCE(o.phone, ''), '\D', '', 'g'), 10) = ${cleanPhone}
      )
    ORDER BY o.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `;
  return { data: rows, total, page, totalPages: Math.ceil(total / limit) };
}


export async function createOrder(data: {
  restaurant_id: string;
  customer_name: string;
  phone?: string | null;
  total_price: number;
  subtotal?: number;
  discount_amount?: number;
  gst_amount?: number;
  gst_rate?: number;
  gst_type?: string;
  notes?: string;
  party_size?: number;
  table_number?: string;
  order_type?: string;
  status?: string;
  is_pos?: boolean;
  is_paid?: boolean;
  payment_method?: string;
  payment_split?: any;
  staff_id?: string;
  business_date?: string;
  loyalty_reward_id?: string;
  items: {
    product_id: string;
    quantity: number;
    price_at_purchase: number;
    notes?: string;
    selected_variant?: any;
    selected_customizations?: any[];
    customization_summary?: string;
  }[];
}) {
  // 1. Group by product_id for stock deduction & inventory checks
  const stockMap = new Map<string, number>();
  // 2. Group by product_id, price, notes, and customizations for separate line items
  const lineItemMap = new Map<string, {
    product_id: string;
    quantity: number;
    price_at_purchase: number;
    notes?: string;
    selected_variant?: any;
    selected_customizations?: any[];
    customization_summary?: string | null;
  }>();

  for (const item of data.items) {
    const qty = Number(item.quantity);
    const price = Number(item.price_at_purchase);
    const itemNote = (item.notes || '').trim();

    if (!item.product_id || !Number.isInteger(qty) || qty <= 0) {
      throw new Error('Each order item must include a valid product and quantity');
    }
    if (!Number.isFinite(price) || price < 0) {
      throw new Error('Each order item must include a valid price');
    }

    stockMap.set(item.product_id, (stockMap.get(item.product_id) || 0) + qty);

    const variantId = item.selected_variant?.id || '';
    const custKey = Array.isArray(item.selected_customizations)
      ? item.selected_customizations.map((c: any) => c.option_id).sort().join(',')
      : '';
    const lineKey = `${item.product_id}:::${price}:::${itemNote}:::${variantId}:::${custKey}`;
    const existing = lineItemMap.get(lineKey);
    if (existing) {
      existing.quantity += qty;
    } else {
      lineItemMap.set(lineKey, {
        product_id: item.product_id,
        quantity: qty,
        price_at_purchase: price,
        notes: itemNote || undefined,
        selected_variant: item.selected_variant || null,
        selected_customizations: item.selected_customizations || [],
        customization_summary: item.customization_summary || null,
      });
    }
  }

  const normalizedItems = Array.from(lineItemMap.values());
  if (normalizedItems.length === 0) {
    throw new Error('At least one valid item is required.');
  }

  const stockProductIds = Array.from(stockMap.keys());
  const stockQuantities = Array.from(stockMap.values());

  const productIds = normalizedItems.map((i) => i.product_id);
  const quantities = normalizedItems.map((i) => i.quantity);
  const prices = normalizedItems.map((i) => i.price_at_purchase);
  const itemNotes = normalizedItems.map((i) => i.notes || null);
  const selectedVariants = normalizedItems.map((i) => i.selected_variant ? JSON.stringify(i.selected_variant) : null);
  const selectedCustomizations = normalizedItems.map((i) => i.selected_customizations && i.selected_customizations.length > 0 ? JSON.stringify(i.selected_customizations) : null);
  const customizationSummaries = normalizedItems.map((i) => i.customization_summary || null);

  const computedTotal = Math.round(
    normalizedItems.reduce((sum, item) => sum + item.quantity * item.price_at_purchase, 0) * 100
  ) / 100;

  // Use passed subtotal or computed total
  const finalSubtotal = data.subtotal ?? computedTotal;
  const discountVal = Number(data.discount_amount) || 0;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const reserveResult = await client.query(
      `
        WITH req AS (
          SELECT pid::uuid AS product_id, qty::int AS qty
          FROM unnest($1::uuid[], $2::int[]) AS t(pid, qty)
        ),
        updated AS (
          UPDATE products p
          SET
            stock_quantity = p.stock_quantity - r.qty,
            status = CASE
              WHEN p.stock_quantity - r.qty <= 0 THEN 'OUT_OF_STOCK'
              WHEN p.stock_quantity - r.qty <= p.buffer_quantity THEN 'LOW_STOCK'
              ELSE 'AVAILABLE'
            END,
            updated_at = NOW()
          FROM req r
          WHERE p.id = r.product_id
            AND p.stock_quantity >= r.qty
            AND p.is_active = true
          RETURNING p.id
        )
        SELECT
          (SELECT COUNT(*)::int FROM req) AS requested_count,
          (SELECT COUNT(*)::int FROM updated) AS updated_count
      `,
      [stockProductIds, stockQuantities]
    );

    const requestedCount = Number(reserveResult.rows[0]?.requested_count || 0);
    const updatedCount = Number(reserveResult.rows[0]?.updated_count || 0);

    if (updatedCount !== requestedCount) {
      const stockCheck = await client.query(
        `
          SELECT 
            r.pid AS product_id,
            r.qty AS requested_qty,
            p.name,
            COALESCE(p.stock_quantity, 0) AS current_stock,
            p.is_active
          FROM unnest($1::uuid[], $2::int[]) AS r(pid, qty)
          LEFT JOIN products p ON p.id = r.pid
        `,
        [stockProductIds, stockQuantities]
      );

      const issues: string[] = [];
      for (const row of stockCheck.rows) {
        const reqQty = Number(row.requested_qty || 0);
        const name = row.name || 'Selected item';
        const isAvailable = Boolean(row.name && row.is_active);
        const availStock = Number(row.current_stock ?? 0);

        if (!isAvailable) {
          issues.push(`"${name}" is no longer available`);
        } else if (availStock <= 0) {
          issues.push(`"${name}" is out of stock (0 available)`);
        } else if (availStock < reqQty) {
          issues.push(`"${name}" only has ${availStock} available (${reqQty} requested)`);
        }
      }

      if (issues.length > 0) {
        throw new Error(issues.join(' • '));
      }
      throw new Error('One or more items are out of stock or no longer available.');
    }

    // 0.2 Check & deduct Variant-level and Option-level stock if configured
    const custProductRows = await client.query(
      `SELECT id, restaurant_id, name, description, price, image_url, stock_quantity, buffer_quantity, status, category, dietary_preference, counter, has_customizations, variants, customization_groups 
       FROM products 
       WHERE id = ANY($1::uuid[]) AND has_customizations = TRUE 
       FOR UPDATE`,
      [stockProductIds]
    );

    const updatedCustomProducts: any[] = [];
    if (custProductRows.rows.length > 0) {
      const prodMap = new Map(custProductRows.rows.map((r: any) => [String(r.id), r]));
      const customIssues: string[] = [];

      for (const item of normalizedItems) {
        const prod = prodMap.get(String(item.product_id));
        if (!prod) continue;

        let variantsChanged = false;
        let groupsChanged = false;

        // Check & deduct Variant stock
        if (item.selected_variant && Array.isArray(prod.variants)) {
          const varIndex = prod.variants.findIndex((v: any) => v.id === item.selected_variant?.id);
          if (varIndex !== -1) {
            const variant = prod.variants[varIndex];
            if (typeof variant.stock_quantity === 'number') {
              if (variant.stock_quantity < item.quantity) {
                customIssues.push(`"${variant.name}" for "${prod.name}" only has ${variant.stock_quantity} available (${item.quantity} requested)`);
              } else {
                variant.stock_quantity -= item.quantity;
                variantsChanged = true;
              }
            }
          }
        }

        // Check & deduct Customization Option stock
        if (Array.isArray(item.selected_customizations) && Array.isArray(prod.customization_groups)) {
          for (const selectedOpt of item.selected_customizations) {
            for (const grp of prod.customization_groups) {
              if (grp.id === selectedOpt.group_id && Array.isArray(grp.options)) {
                const optIndex = grp.options.findIndex((o: any) => o.id === selectedOpt.option_id);
                if (optIndex !== -1) {
                  const option = grp.options[optIndex];
                  if (typeof option.stock_quantity === 'number') {
                    if (option.stock_quantity < item.quantity) {
                      customIssues.push(`Option "${option.name}" only has ${option.stock_quantity} available (${item.quantity} requested)`);
                    } else {
                      option.stock_quantity -= item.quantity;
                      groupsChanged = true;
                    }
                  }
                }
              }
            }
          }
        }

        if (variantsChanged || groupsChanged) {
          if (!updatedCustomProducts.some(p => p.id === prod.id)) {
            updatedCustomProducts.push(prod);
          }
        }
      }

      if (customIssues.length > 0) {
        throw new Error(customIssues.join(' • '));
      }

      for (const prod of updatedCustomProducts) {
        await client.query(
          `UPDATE products 
           SET variants = $1::jsonb, customization_groups = $2::jsonb, updated_at = NOW() 
           WHERE id = $3::uuid`,
          [JSON.stringify(prod.variants), JSON.stringify(prod.customization_groups), prod.id]
        );
      }
    }

    // 1. Ensure user exists
    let userId: string | null = null;
    if (data.phone) {
      const userRes = await client.query(`
        INSERT INTO users (name, phone, role)
        VALUES ($1, $2, 'USER')
        ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name
        RETURNING id
      `, [data.customer_name || 'Guest', data.phone]);
      userId = userRes.rows[0].id;
    }

    // 2. Check if order is placed via table QR (table_number exists) or POS -> Set PREPARING, else PENDING
    const isTableOrder = Boolean(data.table_number && data.table_number.trim() !== '');
    const isPosOrder = Boolean(data.is_pos);
    const targetStatus = (data.status === 'PREPARING' || isPosOrder || isTableOrder) ? 'PREPARING' : (data.status || 'PENDING');

    let statusRes = await client.query(`SELECT id FROM queue_status WHERE restaurant_id = $1 AND possible_queue_status = $2 LIMIT 1`, [data.restaurant_id, targetStatus]);

    if (statusRes.rows.length === 0) {
      // Fallback to any valid queue status id just to satisfy foreign key (if required), but force the string name
      statusRes = await client.query(`SELECT id FROM queue_status WHERE restaurant_id = $1 ORDER BY priority ASC, id ASC LIMIT 1`, [data.restaurant_id]);
    }

    const statusId = statusRes.rows[0]?.id;
    const defaultStatus = targetStatus; // Strictly PENDING or PREPARING

    // 3. Lock the restaurant to prevent token number race conditions
    await client.query(`SELECT id FROM restaurants WHERE id = $1 FOR UPDATE`, [data.restaurant_id]);

    // 4. Get next token number (continuing from all time)
    const tokenRes = await client.query(`
      SELECT COALESCE(MAX(token_number), 0) + 1 AS next_token 
      FROM queues 
      WHERE restaurant_id = $1
    `, [data.restaurant_id]);
    const nextToken = tokenRes.rows[0].next_token;

    // 4. Create Queue Entry
    const queueRes = await client.query(`
      INSERT INTO queues (
        restaurant_id, user_id, queue_status_id, token_number, 
        queue_type, party_size, notes, business_date
      ) VALUES ($1, $2, $3, $4, 'ORDER', $5, $6, COALESCE($7, CURRENT_DATE))
      RETURNING id
    `, [data.restaurant_id, userId, statusId, nextToken, data.party_size || 1, data.notes || '', data.business_date || null]);
    const queueId = queueRes.rows[0].id;

    // Determine status timestamp
    const pendingAt = targetStatus === 'PENDING' ? new Date().toISOString() : new Date().toISOString();
    const preparingAt = targetStatus === 'PREPARING' ? new Date().toISOString() : null;

    // Handle table_id and table_session_id if order has table_number
    let tableId: string | null = null;
    let tableSessionId: string | null = null;

    if (data.table_number && data.table_number.trim() !== '') {
      const sessionInfo = await findOrCreateTableSession(client, data.restaurant_id, data.table_number, data.party_size || 1);
      tableId = sessionInfo.tableId;
      tableSessionId = sessionInfo.tableSessionId;
    }

    const isUuid = (str?: string | null) => Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));
    const validStaffId = isUuid(data.staff_id) ? data.staff_id : null;

    const isPaid = Boolean(data.is_paid);
    const paidAt = isPaid ? new Date().toISOString() : null;
    const paymentMethod = isPaid ? (data.payment_method || 'CASH') : (data.payment_method || null);
    const paymentSplit = data.payment_split ? JSON.stringify(data.payment_split) : null;

    let finalTotalPrice = data.total_price;
    let effectiveSubtotal = finalSubtotal;
    if (data.payment_split && typeof data.payment_split === 'object') {
      const sum = Object.values(data.payment_split).reduce((acc: number, val: any) => {
        const num = parseFloat(val as string);
        return !isNaN(num) ? acc + num : acc;
      }, 0);
      if (sum > 0) {
        finalTotalPrice = Math.round(sum * 100) / 100;
        if (!data.gst_type || data.gst_type === 'NONE') {
          effectiveSubtotal = finalTotalPrice;
        }
      }
    }

    const orderResult = await client.query(
      `
        INSERT INTO orders (
          restaurant_id, queue_id, user_id, customer_name, phone, total_price, status, is_paid, 
          notes, party_size, ticket_number, table_number, table_id, table_session_id, staff_id, business_date, subtotal, 
          gst_amount, gst_rate, gst_type, pending_at, preparing_at, order_type, paid_at, payment_method, payment_split, discount_amount, loyalty_reward_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, COALESCE($16, CURRENT_DATE), $17, $18, $19, $20, $21, $22, $23, $24, $25, $26::jsonb, $27, $28)
        RETURNING id
      `,
      [
        data.restaurant_id,
        queueId,
        userId,
        data.customer_name || 'Walk-in',
        data.phone || null,
        finalTotalPrice,
        defaultStatus,
        isPaid,
        data.notes || null,
        data.party_size || 1,
        nextToken,
        data.table_number || null,
        tableId,
        tableSessionId,
        validStaffId,
        data.business_date || null,
        effectiveSubtotal,
        data.gst_amount || 0,
        data.gst_rate || 0,
        data.gst_type || 'NONE',
        pendingAt,
        preparingAt,
        data.order_type || 'DINE_IN',
        paidAt,
        paymentMethod,
        paymentSplit,
        discountVal,
        data.loyalty_reward_id || null
      ]
    );

    const orderId = orderResult.rows[0]?.id;
    if (!orderId) {
      throw new Error('Failed to create order.');
    }

    await client.query(
      `
        INSERT INTO order_items (order_id, product_id, quantity, price_at_purchase, status, counter, prepared_at, notes, selected_variant, selected_customizations, customization_summary)
        SELECT 
          $1::uuid, 
          t.pid, 
          t.qty, 
          t.price, 
          $5::varchar, 
          COALESCE(NULLIF(p.counter, ''), 'Kitchen'),
          CASE WHEN $5::varchar = 'PREPARING' THEN NOW() ELSE NULL END,
          NULLIF(TRIM(t.note), ''),
          t.variant::jsonb,
          t.customizations::jsonb,
          NULLIF(TRIM(t.summary), '')
        FROM unnest($2::uuid[], $3::int[], $4::numeric[], $6::text[], $7::text[], $8::text[], $9::text[]) AS t(pid, qty, price, note, variant, customizations, summary)
        LEFT JOIN products p ON p.id = t.pid
      `,
      [orderId, productIds, quantities, prices, defaultStatus, itemNotes, selectedVariants, selectedCustomizations, customizationSummaries]
    );

    // Auto-deduct inventory ingredients for products with configured BOM recipes
    try {
      const { deductInventoryForOrder } = await import('@/lib/inventory');
      await deductInventoryForOrder(client, data.restaurant_id, orderId, normalizedItems);
    } catch (invErr) {
      console.error('Non-blocking inventory auto-deduction error:', invErr);
    }

    // Process billing if order was placed as already paid
    if (isPaid) {
      try {
        const { BillingService } = await import('@/modules/billing/billing.service');
        await BillingService.processOrderBilling(client, data.restaurant_id, orderId, Number(finalTotalPrice));
      } catch (billErr) {
        console.error('Non-blocking billing processing error on createOrder:', billErr);
      }
    }

    await client.query('COMMIT');

    // Notify connected clients of updated variant / option stock
    if (updatedCustomProducts.length > 0) {
      import('@/lib/pusher').then(({ pusherServer }) => {
        for (const prod of updatedCustomProducts) {
          pusherServer.trigger(`queue-channel-${data.restaurant_id}`, 'product_updated', prod).catch(() => {});
        }
      }).catch(() => {});
    }

    // Trigger loyalty reward earning if order was placed as already paid
    if (isPaid) {
      processLoyaltyForCompletedOrder(data.restaurant_id, orderId, data.phone || undefined, Number(data.total_price || 0)).catch(err => console.error('Loyalty process error on createOrder:', err));
    }
    // Automated Finance Stream: Record POS income if order placed as paid
    if (isPaid) {
      import('@/modules/finance/finance.service').then(({ FinanceService }) => {
        FinanceService.recordPosIncome(orderId).catch(err => console.error('Finance income record on createOrder error:', err));
      }).catch(() => { });
    }

    return await getOrderById(data.restaurant_id, orderId);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function findOrCreateTableSession(
  clientOrPool: any,
  restaurantId: string,
  tableNumber: string,
  partySize: number = 1
): Promise<{ tableId: string; tableSessionId: string }> {
  const cleanTableNum = tableNumber.trim();
  const leadTableNum = cleanTableNum.includes('+') ? cleanTableNum.split('+')[0].trim() : cleanTableNum;

  let tableRes = await clientOrPool.query(
    `SELECT id FROM restaurant_tables WHERE restaurant_id = $1 AND (table_number = $2 OR table_number = $3) LIMIT 1`,
    [restaurantId, cleanTableNum, leadTableNum]
  );

  let tableId: string;
  if (tableRes.rows.length === 0) {
    const newTable = await clientOrPool.query(
      `INSERT INTO restaurant_tables (restaurant_id, table_number, capacity, status)
       VALUES ($1, $2, $3, 'OCCUPIED')
       ON CONFLICT (restaurant_id, table_number) DO UPDATE SET status = 'OCCUPIED'
       RETURNING id`,
      [restaurantId, cleanTableNum, partySize || 4]
    );
    tableId = newTable.rows[0].id;
  } else {
    tableId = tableRes.rows[0].id;
  }

  await clientOrPool.query(
    `UPDATE restaurant_tables SET status = 'OCCUPIED', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [tableId]
  );

  // Also set any merged partner tables in this group to OCCUPIED
  await clientOrPool.query(
    `UPDATE restaurant_tables 
     SET status = 'OCCUPIED', updated_at = CURRENT_TIMESTAMP 
     WHERE restaurant_id = $1 
       AND (
         merged_into_table_id = $2 
         OR id = (SELECT merged_into_table_id FROM restaurant_tables WHERE id = $2 AND merged_into_table_id IS NOT NULL)
       )`,
    [restaurantId, tableId]
  ).catch((err: any) => console.error('Failed to sync merged partner table statuses:', err));

  let sessionRes = await clientOrPool.query(
    `SELECT id FROM table_sessions
     WHERE restaurant_id = $1 AND table_id = $2 AND status = 'OPEN'
     ORDER BY started_at DESC LIMIT 1`,
    [restaurantId, tableId]
  );

  let tableSessionId: string;
  if (sessionRes.rows.length > 0) {
    tableSessionId = sessionRes.rows[0].id;
    if (partySize > 1) {
      await clientOrPool.query(
        `UPDATE table_sessions SET party_size = GREATEST(COALESCE(party_size, 1), $1), updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
        [partySize, tableSessionId]
      );
    }
  } else {
    const newSession = await clientOrPool.query(
      `INSERT INTO table_sessions (restaurant_id, table_id, party_size, status, started_at)
       VALUES ($1, $2, $3, 'OPEN', CURRENT_TIMESTAMP)
       RETURNING id`,
      [restaurantId, tableId, partySize || 1]
    );
    tableSessionId = newSession.rows[0].id;
  }

  return { tableId, tableSessionId };
}

export async function checkAndCloseTableSession(
  clientOrPool: any,
  restaurantId: string,
  tableNumber?: string | null,
  tableId?: string | null
) {
  if ((!tableNumber || tableNumber.trim() === '') && !tableId) return;

  const cleanTableNum = (tableNumber || '').trim();
  const individualNums = cleanTableNum.includes('+')
    ? cleanTableNum.split('+').map(s => s.trim()).filter(Boolean)
    : (cleanTableNum ? [cleanTableNum] : []);

  // 1. Find all directly referenced tables by ID or table number
  const queryParts: string[] = [];
  const queryParams: any[] = [restaurantId];

  if (tableId) {
    queryParams.push(tableId);
    queryParts.push(`id = $${queryParams.length}`);
  }
  if (cleanTableNum) {
    queryParams.push(cleanTableNum);
    queryParts.push(`LOWER(TRIM(table_number)) = LOWER(TRIM($${queryParams.length}))`);
  }
  if (individualNums.length > 0) {
    queryParams.push(individualNums);
    queryParts.push(`table_number = ANY($${queryParams.length}::text[])`);
  }

  const matchedRes = await clientOrPool.query(
    `SELECT id, table_number, merged_into_table_id 
     FROM restaurant_tables 
     WHERE restaurant_id = $1 AND (${queryParts.join(' OR ')})`,
    queryParams
  );

  if (matchedRes.rows.length === 0) return;

  // 2. Resolve primary table IDs for any merged groups
  const primaryTableIds = new Set<string>();
  for (const row of matchedRes.rows) {
    if (row.merged_into_table_id) {
      primaryTableIds.add(String(row.merged_into_table_id));
    } else {
      primaryTableIds.add(String(row.id));
    }
  }

  // 3. Find ALL tables belonging to these merge groups (primary tables + secondary tables merged into them)
  const groupRes = await clientOrPool.query(
    `SELECT id, table_number, merged_into_table_id
     FROM restaurant_tables
     WHERE restaurant_id = $1
       AND (id = ANY($2::uuid[]) OR merged_into_table_id = ANY($2::uuid[]))`,
    [restaurantId, Array.from(primaryTableIds)]
  );

  if (groupRes.rows.length === 0) return;

  const allGroupTableIds: string[] = groupRes.rows.map((r: any) => r.id);
  const allGroupTableNumbers: string[] = groupRes.rows.map((r: any) => r.table_number.trim());
  const isMergedGroup = groupRes.rows.length > 1 || groupRes.rows.some((r: any) => r.merged_into_table_id !== null);

  // 4. Check for ANY remaining active orders across the entire table group
  const activeCheck = await clientOrPool.query(
    `SELECT COUNT(*)::int as active_count
     FROM orders
     WHERE restaurant_id = $1
       AND status NOT IN ('CLOSED', 'CANCELLED', 'EXPIRED')
       AND (order_type IS NULL OR order_type NOT IN ('TAKEAWAY', 'DELIVERY'))
       AND (
         table_id = ANY($2::uuid[])
         OR table_number = ANY($3::text[])
         OR EXISTS (
           SELECT 1 FROM unnest($3::text[]) tnum
           WHERE ('+' || orders.table_number || '+') LIKE ('%+' || tnum || '+%')
         )
       )`,
    [restaurantId, allGroupTableIds, allGroupTableNumbers]
  );

  const activeCount = Number(activeCheck.rows[0]?.active_count || 0);

  // 5. If no more active orders remain on this table / merged group
  if (activeCount === 0) {
    // Close open table sessions for all tables in this group
    await clientOrPool.query(
      `UPDATE table_sessions
       SET status = 'CLOSED', ended_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE restaurant_id = $1 AND table_id = ANY($2::uuid[]) AND status = 'OPEN'`,
      [restaurantId, allGroupTableIds]
    );

    // Set table status to AVAILABLE
    await clientOrPool.query(
      `UPDATE restaurant_tables
       SET status = 'AVAILABLE',
           updated_at = CURRENT_TIMESTAMP
       WHERE restaurant_id = $1 AND id = ANY($2::uuid[])`,
      [restaurantId, allGroupTableIds]
    );
  }
}

export async function updateOrderStatus(restaurantId: string, id: string, status: string, tableNumber?: string) {
  if (status === 'PAID') {
    throw new Error("Order status 'PAID' has been replaced by 'CLOSED'. Use status 'CLOSED' with payment fields instead.");
  }

  let timestampSet = '';
  if (status === 'PENDING') timestampSet = ', pending_at = COALESCE(pending_at, CURRENT_TIMESTAMP)';
  else if (status === 'PREPARING') timestampSet = ', preparing_at = COALESCE(preparing_at, CURRENT_TIMESTAMP)';
  else if (status === 'SERVED') timestampSet = ', served_at = COALESCE(served_at, CURRENT_TIMESTAMP)';
  else if (status === 'CLOSED') timestampSet = ', closed_at = COALESCE(closed_at, CURRENT_TIMESTAMP), served_at = COALESCE(served_at, CURRENT_TIMESTAMP), running_duration_seconds = COALESCE(running_duration_seconds, GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (COALESCE(closed_at, CURRENT_TIMESTAMP) - COALESCE(pending_at, created_at))))::int))';
  else if (status === 'CANCELLED' || status === 'EXPIRED') timestampSet = ', is_paid = false, paid_at = NULL';

  // Check if tableNumber is assigned or updated
  let tableId: string | undefined = undefined;
  let tableSessionId: string | undefined = undefined;

  if (tableNumber && tableNumber.trim() !== '') {
    const sessionInfo = await findOrCreateTableSession(pool, restaurantId, tableNumber, 1);
    tableId = sessionInfo.tableId;
    tableSessionId = sessionInfo.tableSessionId;
  }

  const setTableFields = tableNumber && tableNumber.trim() !== ''
    ? `, table_number = $2, table_id = '${tableId}', table_session_id = '${tableSessionId}'`
    : `, table_number = COALESCE($2, table_number)`;

  const queryText = `
    UPDATE orders
    SET status = $1::varchar,
        updated_at = CURRENT_TIMESTAMP
        ${setTableFields}
        ${timestampSet}
    WHERE restaurant_id = $3 AND id = $4
    RETURNING *
  `;

  const res = await pool.query(queryText, [status, tableNumber ?? null, restaurantId, id]);
  const updatedOrder = res.rows[0] || null;

  // Re-evaluate table occupancy and close session if order is CLOSED, CANCELLED, or EXPIRED
  const activeTableNum = tableNumber || updatedOrder?.table_number;
  if (activeTableNum && (status === 'CLOSED' || status === 'CANCELLED' || status === 'EXPIRED')) {
    try {
      await checkAndCloseTableSession(pool, restaurantId, activeTableNum, updatedOrder?.table_id);
    } catch (tblErr) {
      console.error('Error re-evaluating table occupancy & session:', tblErr);
    }
  }

  // Sync item status if master order status changed
  if (status === 'CANCELLED') {
    try { await pool.query(`UPDATE order_items SET status = 'CANCELLED' WHERE order_id = $1`, [id]); } catch (_) { }
  } else if (status === 'PREPARING') {
    try { await pool.query(`UPDATE order_items SET status = 'PREPARING', prepared_at = COALESCE(prepared_at, NOW()) WHERE order_id = $1 AND status = 'PENDING'`, [id]); } catch (_) { }
  } else if (status === 'READY') {
    try { await pool.query(`UPDATE order_items SET status = 'READY', ready_at = COALESCE(ready_at, NOW()) WHERE order_id = $1 AND status IN ('PENDING', 'PREPARING')`, [id]); } catch (_) { }
  } else if (status === 'SERVED' || status === 'CLOSED' || status === 'COMPLETED') {
    try { await pool.query(`UPDATE order_items SET status = 'SERVED', served_at = COALESCE(served_at, NOW()), ready_at = COALESCE(ready_at, NOW()) WHERE order_id = $1 AND status IN ('PENDING', 'PREPARING', 'READY')`, [id]); } catch (_) { }
  } else if (status === 'PENDING') {
    try { await pool.query(`UPDATE order_items SET status = 'PENDING' WHERE order_id = $1 AND status IN ('PREPARING', 'READY')`, [id]); } catch (_) { }
  }
  // Trigger Loyalty Points processing: Cancellations take precedence over is_paid
  if (status === 'CANCELLED' || status === 'REFUNDED') {
    processLoyaltyForCancelledOrder(restaurantId, id).catch(err => console.error('Loyalty cancel error:', err));
  } else if (status === 'CLOSED' || status === 'COMPLETED' || updatedOrder?.is_paid) {
    processLoyaltyForCompletedOrder(restaurantId, id, updatedOrder?.phone, Number(updatedOrder?.total_price || 0)).catch(err => console.error('Loyalty process error:', err));
  }

  // Trigger Finance Income recording (Automated Data Stream)
  if (status === 'CLOSED' || status === 'COMPLETED' || updatedOrder?.is_paid) {
    import('@/modules/finance/finance.service').then(({ FinanceService }) => {
      FinanceService.recordPosIncome(id).catch(err => console.error('Finance income record error:', err));
    }).catch(() => { });
  } else if (status === 'CANCELLED' || status === 'REFUNDED') {
    import('@/modules/finance/finance.service').then(({ FinanceService }) => {
      FinanceService.recordPosIncome(id).catch(err => console.error('Finance cancel record error:', err));
    }).catch(() => { });
  }

  return updatedOrder;
}

export async function completeOrderAndBill(restaurantId: string, id: string, status: string | undefined, isPaid: boolean | undefined, tableNumber?: string, paymentMethod?: string, paymentSplit?: any) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Fetch existing order to verify values
    const orderRes = await client.query(`
      SELECT is_paid, status, total_price, subtotal, gst_type, gst_rate, gst_amount, ticket_number, table_number, table_id, table_session_id, party_size, order_type FROM orders WHERE restaurant_id = $1 AND id = $2 FOR UPDATE
    `, [restaurantId, id]);

    if (orderRes.rows.length === 0) {
      throw new Error('Order not found');
    }

    const existing = orderRes.rows[0];
    const nextStatus = status === 'PAID' ? 'CLOSED' : (status || existing.status);
    let nextIsPaid: boolean;
    if (nextStatus === 'CANCELLED' || nextStatus === 'EXPIRED') {
      nextIsPaid = false;
    } else if (typeof isPaid === 'boolean') {
      nextIsPaid = isPaid;
    } else if (nextStatus === 'CLOSED') {
      nextIsPaid = true;
    } else {
      nextIsPaid = existing.is_paid;
    }

    const previousTable = existing.table_number;
    let nextTableNumber = existing.table_number;
    let nextTableId = existing.table_id;
    let nextTableSessionId = existing.table_session_id;

    if (tableNumber !== undefined) {
      const trimmedTable = tableNumber ? tableNumber.trim() : null;
      if (!trimmedTable) {
        nextTableNumber = null;
        nextTableId = null;
        nextTableSessionId = null;
      } else {
        nextTableNumber = trimmedTable;
        if (nextTableNumber !== previousTable) {
          const sessionInfo = await findOrCreateTableSession(client, restaurantId, nextTableNumber, existing.party_size || 1);
          nextTableId = sessionInfo.tableId;
          nextTableSessionId = sessionInfo.tableSessionId;
        }
      }
    }

    const splitJson = paymentSplit ? (typeof paymentSplit === 'string' ? paymentSplit : JSON.stringify(paymentSplit)) : null;

    let splitTotal: number | null = null;
    if (paymentSplit && typeof paymentSplit === 'object') {
      const sum = Object.values(paymentSplit).reduce((acc: number, val: any) => {
        const num = parseFloat(val as string);
        return !isNaN(num) ? acc + num : acc;
      }, 0);
      if (sum > 0) {
        splitTotal = Math.round(sum * 100) / 100;
      }
    }

    // Update order
    const updateRes = await client.query(`
      UPDATE orders
      SET status = $1::varchar,
          is_paid = $2,
          table_number = $3,
          table_id = $4,
          table_session_id = $5,
          payment_method = COALESCE($6, payment_method),
          payment_split = CASE WHEN $9::jsonb IS NOT NULL THEN $9::jsonb ELSE payment_split END,
          total_price = CASE WHEN $10::numeric IS NOT NULL THEN $10::numeric ELSE total_price END,
          subtotal = CASE WHEN $10::numeric IS NOT NULL AND (gst_type IS NULL OR gst_type = 'NONE') THEN $10::numeric ELSE subtotal END,
          paid_at = CASE WHEN $2 = true AND paid_at IS NULL THEN NOW() WHEN $2 = false THEN NULL ELSE paid_at END,
          pending_at = CASE WHEN $1::varchar = 'PENDING' AND pending_at IS NULL THEN NOW() ELSE pending_at END,
          preparing_at = CASE WHEN $1::varchar = 'PREPARING' AND preparing_at IS NULL THEN NOW() ELSE preparing_at END,
          closed_at = CASE WHEN $1::varchar = 'CLOSED' AND closed_at IS NULL THEN NOW() ELSE closed_at END,
          served_at = CASE WHEN ($1::varchar = 'SERVED' OR $1::varchar = 'CLOSED') AND served_at IS NULL THEN NOW() ELSE served_at END,
          running_duration_seconds = CASE
            WHEN $1::varchar = 'CLOSED' AND running_duration_seconds IS NULL
            THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (COALESCE(closed_at, NOW()) - COALESCE(pending_at, created_at))))::int)
            ELSE running_duration_seconds
          END,
          updated_at = NOW()
      WHERE restaurant_id = $7 AND id = $8
      RETURNING id, status, table_number, updated_at, customer_name, phone, total_price, subtotal, is_paid, notes, party_size, ticket_number, created_at, payment_method, payment_split, pending_at, preparing_at, served_at, closed_at, paid_at, running_duration_seconds
    `, [nextStatus, nextIsPaid, nextTableNumber, nextTableId, nextTableSessionId, paymentMethod || null, restaurantId, id, splitJson, splitTotal]);

    const updatedOrder = updateRes.rows[0];

    // Sync item status if master order status changed
    if (nextStatus === 'CANCELLED') {
      await client.query(`UPDATE order_items SET status = 'CANCELLED' WHERE order_id = $1`, [id]);
    } else if (nextStatus === 'PREPARING') {
      await client.query(`UPDATE order_items SET status = 'PREPARING', prepared_at = COALESCE(prepared_at, NOW()) WHERE order_id = $1 AND status = 'PENDING'`, [id]);
    } else if (nextStatus === 'READY') {
      await client.query(`UPDATE order_items SET status = 'READY', ready_at = COALESCE(ready_at, NOW()) WHERE order_id = $1 AND status IN ('PENDING', 'PREPARING')`, [id]);
    } else if (nextStatus === 'SERVED' || nextStatus === 'CLOSED' || nextStatus === 'COMPLETED') {
      await client.query(`UPDATE order_items SET status = 'SERVED', served_at = COALESCE(served_at, NOW()), ready_at = COALESCE(ready_at, NOW()) WHERE order_id = $1 AND status IN ('PENDING', 'PREPARING', 'READY')`, [id]);
    } else if (nextStatus === 'PENDING') {
      await client.query(`UPDATE order_items SET status = 'PENDING' WHERE order_id = $1 AND status IN ('PREPARING', 'READY')`, [id]);
    }

    const effectiveTotal = (nextIsPaid && splitTotal && splitTotal > 0) ? splitTotal : Number(existing.total_price);

    // Process billing if order is now paid/completed (and wasn't paid before)
    if (nextIsPaid && !existing.is_paid) {
      const { BillingService } = await import('@/modules/billing/billing.service');
      await BillingService.processOrderBilling(client, restaurantId, id, effectiveTotal);
    }

    await client.query('COMMIT');

    // Re-evaluate table occupancy and close session if table changed or order is CLOSED, CANCELLED, or EXPIRED
    if (previousTable && (nextTableNumber !== previousTable)) {
      try {
        await checkAndCloseTableSession(pool, restaurantId, previousTable, existing.table_id);
      } catch (tblErr) {
        console.error('Error re-evaluating previous table occupancy:', tblErr);
      }
    }

    const activeTableNum = nextTableNumber || previousTable;
    if (activeTableNum && (nextStatus === 'CLOSED' || nextStatus === 'CANCELLED' || nextStatus === 'EXPIRED')) {
      try {
        await checkAndCloseTableSession(pool, restaurantId, activeTableNum, nextTableId || existing.table_id);
      } catch (tblErr) {
        console.error('Error re-evaluating table occupancy & session:', tblErr);
      }
    }

    // Trigger Loyalty Points processing: Cancellations take precedence
    if (nextStatus === 'CANCELLED' || nextStatus === 'REFUNDED') {
      processLoyaltyForCancelledOrder(restaurantId, id).catch(err => console.error('Loyalty cancel error:', err));
    } else if (nextIsPaid || nextStatus === 'CLOSED' || nextStatus === 'COMPLETED') {
      processLoyaltyForCompletedOrder(restaurantId, id, updatedOrder?.phone, Number(updatedOrder?.total_price || effectiveTotal)).catch(err => console.error('Loyalty process error:', err));
    }

    // Trigger Finance Income recording (Automated Data Stream)
    if (nextIsPaid || nextStatus === 'CLOSED' || nextStatus === 'COMPLETED') {
      import('@/modules/finance/finance.service').then(({ FinanceService }) => {
        FinanceService.recordPosIncome(id).catch(err => console.error('Finance income record error in completeOrderAndBill:', err));
      }).catch(() => { });
    } else if (nextStatus === 'CANCELLED' || nextStatus === 'REFUNDED') {
      import('@/modules/finance/finance.service').then(({ FinanceService }) => {
        FinanceService.recordPosIncome(id).catch(err => console.error('Finance cancel record error in completeOrderAndBill:', err));
      }).catch(() => { });
    }

    return updatedOrder;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export const closeOrder = completeOrderAndBill;

export async function updateOrderItemStatus(
  restaurantId: string,
  orderId: string,
  options: {
    itemIds?: string[];
    counter?: string;
    status: string;
  }
) {
  const { itemIds, counter, status } = options;
  const upperStatus = status.toUpperCase();

  const validStatuses = ['PENDING', 'PREPARING', 'READY', 'SERVED', 'CANCELLED', 'REJECTED'];
  if (!validStatuses.includes(upperStatus)) {
    throw new Error(`Invalid status: ${status}. Must be one of ${validStatuses.join(', ')}`);
  }

  const orderCheck = await sql`
    SELECT id, restaurant_id, status FROM orders 
    WHERE id = ${orderId} AND restaurant_id = ${restaurantId}
  `;
  if (!orderCheck || orderCheck.length === 0) {
    throw new Error('Order not found or access denied');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const effectiveStatus = upperStatus;
    let query = `
      UPDATE order_items
      SET status = $1::varchar
    `;
    if (effectiveStatus === 'PREPARING') {
      query += `, prepared_at = COALESCE(prepared_at, NOW())`;
    } else if (effectiveStatus === 'READY') {
      query += `, ready_at = COALESCE(ready_at, NOW())`;
    } else if (effectiveStatus === 'SERVED') {
      query += `, served_at = COALESCE(served_at, NOW()), ready_at = COALESCE(ready_at, NOW())`;
    }
    query += ` WHERE order_id = $2::uuid`;

    const params: any[] = [effectiveStatus, orderId];

    if (itemIds && itemIds.length > 0) {
      params.push(itemIds);
      query += ` AND id = ANY($${params.length}::uuid[])`;
    } else if (counter && counter.trim() !== '') {
      params.push(counter.trim().toLowerCase());
      query += ` AND id IN (
        SELECT oi2.id FROM order_items oi2 
        LEFT JOIN products p2 ON p2.id = oi2.product_id 
        WHERE oi2.order_id = $2::uuid AND LOWER(COALESCE(NULLIF(oi2.counter, ''), NULLIF(p2.counter, ''), 'kitchen')) = $${params.length}::varchar
      )`;
    }

    await client.query(query, params);

    // Auto-sync master order status and timestamps based on item statuses and kitchen mode
    const restRes = await client.query(`SELECT kitchen_mode FROM restaurants WHERE id = $1`, [restaurantId]);
    const kitchenMode = restRes.rows[0]?.kitchen_mode || 'KOT';

    const itemsCheck = await client.query(`
      SELECT status FROM order_items 
      WHERE order_id = $1::uuid AND status NOT IN ('CANCELLED', 'REJECTED')
    `, [orderId]);

    const activeItems = itemsCheck.rows;
    if (activeItems.length > 0) {
      const orderRes = await client.query(`SELECT status FROM orders WHERE id = $1`, [orderId]);
      const currentOrderStatus = orderRes.rows[0]?.status;

      const { resolveOrderStatusFromItems } = await import('@/lib/kitchen-workflow');
      const resolvedStatus = resolveOrderStatusFromItems(activeItems, kitchenMode, currentOrderStatus);

      if (resolvedStatus !== currentOrderStatus && !['CLOSED', 'CANCELLED', 'EXPIRED'].includes(currentOrderStatus)) {
        let tsClause = '';
        if (resolvedStatus === 'PREPARING') {
          tsClause = ', preparing_at = COALESCE(preparing_at, NOW())';
        } else if (resolvedStatus === 'READY') {
          tsClause = ', ready_at = COALESCE(ready_at, NOW())';
        } else if (resolvedStatus === 'SERVED') {
          tsClause = ', served_at = COALESCE(served_at, NOW()), ready_at = COALESCE(ready_at, NOW())';
        }

        await client.query(`
          UPDATE orders
          SET status = $1::varchar,
              updated_at = NOW()
              ${tsClause}
          WHERE id = $2
        `, [resolvedStatus, orderId]);
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return await getOrderById(restaurantId, orderId);
}


export async function updateOrderDetails(restaurantId: string, id: string, data: {
  customer_name?: string;
  phone?: string;
  notes?: string | null;
  party_size?: number;
  table_number?: string | null;
  order_type?: string;
  items?: { product_id: string; quantity: number; notes?: string }[];
}) {
  const existingOrder = await getOrderById(restaurantId, id);
  if (!existingOrder) {
    throw new Error('Order not found');
  }

  let nextTotalPrice = Number(existingOrder.total_price || 0);
  let itemsWereAddedOrIncreased = false;

  if (Array.isArray(data.items)) {
    if (data.items.length === 0) {
      throw new Error('At least one item is required');
    }

    const normalizedMap = new Map<string, { quantity: number; notes?: string }>();
    for (const item of data.items) {
      const quantity = Number(item.quantity);
      if (!item.product_id || !Number.isInteger(quantity) || quantity <= 0) {
        throw new Error('Each order item must include a valid product and quantity');
      }
      const existing = normalizedMap.get(item.product_id);
      normalizedMap.set(item.product_id, {
        quantity: (existing?.quantity || 0) + quantity,
        notes: item.notes !== undefined ? item.notes : existing?.notes,
      });
    }

    const nextItems = Array.from(normalizedMap.entries()).map(([product_id, val]) => ({
      product_id,
      quantity: val.quantity,
      notes: val.notes,
    }));

    const existingItemRows = await sql`
      SELECT id, product_id, quantity, price_at_purchase, status, counter, prepared_at, ready_at, notes
      FROM order_items
      WHERE order_id = ${id}
    ` as {
      id: string;
      product_id: string;
      quantity: number;
      price_at_purchase: number;
      status?: string;
      counter?: string;
      prepared_at?: string | Date | null;
      ready_at?: string | Date | null;
      notes?: string | null;
    }[];

    const currentQtyByProduct = new Map<string, number>();
    const existingItemMap = new Map<string, {
      id: string;
      product_id: string;
      quantity: number;
      price_at_purchase: number;
      status: string;
      counter: string;
      prepared_at: string | null;
      ready_at: string | null;
      notes: string | null;
    }>();

    for (const row of existingItemRows) {
      const q = Number(row.quantity);
      currentQtyByProduct.set(row.product_id, (currentQtyByProduct.get(row.product_id) || 0) + q);
      existingItemMap.set(row.product_id, {
        id: row.id,
        product_id: row.product_id,
        quantity: q,
        price_at_purchase: Number(row.price_at_purchase),
        status: (row.status || 'PENDING').toUpperCase(),
        counter: (row.counter && row.counter.trim()) ? row.counter.trim() : 'Kitchen',
        prepared_at: row.prepared_at ? new Date(row.prepared_at).toISOString() : null,
        ready_at: row.ready_at ? new Date(row.ready_at).toISOString() : null,
        notes: row.notes || null,
      });
    }

    const targetProductIds = nextItems.map((item) => item.product_id);
    const productRows = await sql`
      SELECT id, name, price, stock_quantity, buffer_quantity, is_active, counter
      FROM products
      WHERE id = ANY(${targetProductIds})
    ` as {
      id: string;
      name: string;
      price: number;
      stock_quantity: number;
      buffer_quantity: number;
      is_active: boolean;
      counter?: string;
    }[];

    if (productRows.length !== targetProductIds.length) {
      throw new Error('One or more selected products do not exist');
    }

    const productById = new Map<string, {
      id: string;
      name: string;
      price: number;
      stock_quantity: number;
      buffer_quantity: number;
      is_active: boolean;
      counter?: string;
    }>();

    for (const row of productRows) {
      productById.set(row.id, {
        id: row.id,
        name: row.name,
        price: Number(row.price),
        stock_quantity: Number(row.stock_quantity),
        buffer_quantity: Number(row.buffer_quantity),
        is_active: Boolean(row.is_active),
        counter: (row.counter && row.counter.trim()) ? row.counter.trim() : 'Kitchen',
      });
    }

    const unionProductIds = new Set<string>([
      ...Array.from(currentQtyByProduct.keys()),
      ...targetProductIds,
    ]);

    for (const productId of unionProductIds) {
      const previousQty = currentQtyByProduct.get(productId) || 0;
      const nextQty = (normalizedMap.get(productId)?.quantity) || 0;
      const delta = nextQty - previousQty;
      if (delta <= 0) continue;

      const product = productById.get(productId);
      if (!product) {
        throw new Error('A selected product is invalid');
      }
      if (!product.is_active) {
        throw new Error(`${product.name} is no longer available.`);
      }
      if (product.stock_quantity < delta) {
        throw new Error(`Insufficient stock for ${product.name}. Need ${delta}, available ${product.stock_quantity}.`);
      }
    }

    for (const productId of unionProductIds) {
      const previousQty = currentQtyByProduct.get(productId) || 0;
      const nextQty = (normalizedMap.get(productId)?.quantity) || 0;
      const delta = nextQty - previousQty;
      if (delta === 0) continue;

      const product = productById.get(productId);
      if (!product) continue;

      const newStock = product.stock_quantity - delta;
      let status = 'AVAILABLE';
      if (newStock <= 0) status = 'OUT_OF_STOCK';
      else if (newStock <= product.buffer_quantity) status = 'LOW_STOCK';

      await sql`
        UPDATE products
        SET stock_quantity = ${newStock},
            status = ${status},
            updated_at = NOW()
        WHERE id = ${productId}
      `;
    }

    // 1. Delete items that were completely removed from order
    const nextProductIdsSet = new Set(nextItems.map((i) => i.product_id));
    const itemsToDelete = existingItemRows.filter((r) => !nextProductIdsSet.has(r.product_id));
    if (itemsToDelete.length > 0) {
      const idsToDelete = itemsToDelete.map((r) => r.id);
      await sql`DELETE FROM order_items WHERE id = ANY(${idsToDelete})`;
    }

    // 2. Insert new items or update existing items preserving status, counter, and timestamps
    for (const item of nextItems) {
      const product = productById.get(item.product_id);
      if (!product) {
        throw new Error('A selected product is invalid');
      }

      const existing = existingItemMap.get(item.product_id);
      const counter = existing?.counter || product.counter || 'Kitchen';
      const priceAtPurchase = existing?.price_at_purchase ?? product.price;

      if (existing) {
        const isIncreased = item.quantity > existing.quantity;
        let newStatus = existing.status;
        let preparedAt = existing.prepared_at;
        let readyAt = existing.ready_at;

        if (isIncreased) {
          // If items were added to this product, more prep is required
          if (['READY', 'SERVED'].includes(existing.status)) {
            newStatus = 'PREPARING';
            readyAt = null; // Additional quantity not yet ready
          }
          if (!preparedAt) {
            preparedAt = new Date().toISOString();
          }
        }

        await sql`
          UPDATE order_items
          SET quantity = ${item.quantity},
              price_at_purchase = ${priceAtPurchase},
              status = ${newStatus},
              counter = ${counter},
              prepared_at = ${preparedAt},
              ready_at = ${readyAt},
              notes = COALESCE(${item.notes !== undefined ? (item.notes ? item.notes.trim() : null) : null}, notes)
          WHERE id = ${existing.id}
        `;
      } else {
        // Brand new item added to the order
        const initialStatus = existingOrder.status === 'PENDING' ? 'PENDING' : 'PREPARING';
        const preparedAt = initialStatus === 'PREPARING' ? new Date().toISOString() : null;

        await sql`
          INSERT INTO order_items (order_id, product_id, quantity, price_at_purchase, status, counter, prepared_at, notes)
          VALUES (
            ${id}, 
            ${item.product_id}, 
            ${item.quantity}, 
            ${priceAtPurchase}, 
            ${initialStatus}, 
            ${counter}, 
            ${preparedAt},
            ${item.notes ? item.notes.trim() : null}
          )
        `;
      }
    }

    const newSubtotal = Math.round(nextItems.reduce((acc, item) => {
      const product = productById.get(item.product_id);
      const existing = existingItemMap.get(item.product_id);
      const price = existing?.price_at_purchase ?? product?.price ?? 0;
      return acc + (price * item.quantity);
    }, 0) * 100) / 100;

    const gstType = existingOrder.gst_type || 'NONE';
    const gstRate = Number(existingOrder.gst_rate) || 0;
    let newGstAmount = 0;

    if (gstType === 'REGULAR' && gstRate > 0) {
      newGstAmount = Math.round((newSubtotal * gstRate / 100) * 100) / 100;
      nextTotalPrice = Math.round((newSubtotal + newGstAmount) * 100) / 100;
    } else {
      nextTotalPrice = newSubtotal;
    }

    itemsWereAddedOrIncreased = nextItems.some((ni) => {
      const ex = existingItemMap.get(ni.product_id);
      return !ex || ni.quantity > ex.quantity;
    });

    await sql`
      UPDATE orders
      SET subtotal = ${newSubtotal},
          gst_amount = ${newGstAmount},
          total_price = ${nextTotalPrice}
      WHERE id = ${id} AND restaurant_id = ${restaurantId}
    `;
  }

  const previousTable = existingOrder.table_number;
  const effectiveOrderType = (data.order_type || existingOrder.order_type || 'DINE_IN').toUpperCase();

  let nextTableNumber: string | null = existingOrder.table_number || null;
  let nextTableId: string | null = existingOrder.table_id || null;
  let nextTableSessionId: string | null = existingOrder.table_session_id || null;

  if (effectiveOrderType === 'TAKEAWAY' || effectiveOrderType === 'DELIVERY') {
    nextTableNumber = null;
    nextTableId = null;
    nextTableSessionId = null;
  } else if (data.table_number !== undefined) {
    nextTableNumber = data.table_number ? data.table_number.trim() : null;
    if (!nextTableNumber) {
      nextTableId = null;
      nextTableSessionId = null;
    } else if (nextTableNumber !== previousTable) {
      const sessionInfo = await findOrCreateTableSession(pool, restaurantId, nextTableNumber, data.party_size || existingOrder.party_size || 1);
      nextTableId = sessionInfo.tableId;
      nextTableSessionId = sessionInfo.tableSessionId;
    }
  }

  const shouldMoveToPreparing = itemsWereAddedOrIncreased && ['READY', 'SERVED'].includes(existingOrder.status);
  const targetOrderStatus = shouldMoveToPreparing ? 'PREPARING' : existingOrder.status;

  const rows = await sql`
    UPDATE orders
    SET customer_name = COALESCE(${data.customer_name ?? null}, customer_name),
        phone = COALESCE(${data.phone ?? null}, phone),
        notes = COALESCE(${data.notes ?? null}, notes),
        party_size = COALESCE(${data.party_size ?? null}, party_size),
        order_type = ${effectiveOrderType},
        table_number = ${nextTableNumber},
        table_id = ${nextTableId},
        table_session_id = ${nextTableSessionId},
        status = ${targetOrderStatus},
        preparing_at = CASE WHEN ${shouldMoveToPreparing} THEN COALESCE(preparing_at, NOW()) ELSE preparing_at END,
        total_price = ${nextTotalPrice},
        updated_at = NOW()
    WHERE restaurant_id = ${restaurantId} AND id = ${id}
    RETURNING *
  `;

  if (!rows[0]) {
    throw new Error('Order not found');
  }

  // If table was changed or cleared, re-evaluate session of previous table
  if (previousTable && (nextTableNumber !== previousTable)) {
    try {
      await checkAndCloseTableSession(pool, restaurantId, previousTable, existingOrder.table_id);
    } catch (tblErr) {
      console.error('Error re-evaluating previous table occupancy:', tblErr);
    }
  }

  return await getOrderById(restaurantId, id);
}

export async function restoreOrderStock(orderId: string) {
  // 1. Get items of the order
  const items = await sql`
    SELECT product_id, quantity, selected_variant, selected_customizations FROM order_items WHERE order_id = ${orderId}
  `;

  if (items.length === 0) return;

  // 2. Add quantities back and recompute status from the new stock value.
  const qtyByProduct = new Map<string, number>();
  for (const item of items) {
    const productId = String(item.product_id);
    const qty = Number(item.quantity);
    qtyByProduct.set(productId, (qtyByProduct.get(productId) || 0) + qty);
  }

  const productIds = Array.from(qtyByProduct.keys());
  const quantities = productIds.map((id) => qtyByProduct.get(id) || 0);

  await sql`
    UPDATE products p
    SET
      stock_quantity = p.stock_quantity + v.qty,
      status = CASE
        WHEN p.stock_quantity + v.qty <= 0 THEN 'OUT_OF_STOCK'
        WHEN p.stock_quantity + v.qty <= p.buffer_quantity THEN 'LOW_STOCK'
        ELSE 'AVAILABLE'
      END,
      updated_at = NOW()
    FROM (
      SELECT pid, SUM(qty)::int AS qty
      FROM unnest(
        ${productIds}::uuid[],
        ${quantities}::int[]
      ) AS t(pid, qty)
      GROUP BY pid
    ) AS v
    WHERE p.id = v.pid
  `;

  // 3. Restore variant and customization option stock
  try {
    const custProductRows = await sql`
      SELECT id, restaurant_id, name, description, price, image_url, stock_quantity, buffer_quantity, status, category, dietary_preference, counter, has_customizations, variants, customization_groups 
      FROM products 
      WHERE id = ANY(${productIds}::uuid[]) AND has_customizations = TRUE
    `;

    if (custProductRows.length > 0) {
      const prodMap = new Map(custProductRows.map((r: any) => [String(r.id), r]));
      const restoredProducts: any[] = [];

      for (const item of items) {
        const prod = prodMap.get(String(item.product_id));
        if (!prod) continue;
        const qty = Number(item.quantity) || 1;

        let variantsChanged = false;
        let groupsChanged = false;

        const selVariant = typeof item.selected_variant === 'string' ? JSON.parse(item.selected_variant) : item.selected_variant;
        if (selVariant?.id && Array.isArray(prod.variants)) {
          const varIndex = prod.variants.findIndex((v: any) => v.id === selVariant.id);
          if (varIndex !== -1 && typeof prod.variants[varIndex].stock_quantity === 'number') {
            prod.variants[varIndex].stock_quantity += qty;
            variantsChanged = true;
          }
        }

        const selCustomizations = typeof item.selected_customizations === 'string' ? JSON.parse(item.selected_customizations) : item.selected_customizations;
        if (Array.isArray(selCustomizations) && Array.isArray(prod.customization_groups)) {
          for (const c of selCustomizations) {
            for (const grp of prod.customization_groups) {
              if (grp.id === c.group_id && Array.isArray(grp.options)) {
                const optIndex = grp.options.findIndex((o: any) => o.id === c.option_id);
                if (optIndex !== -1 && typeof grp.options[optIndex].stock_quantity === 'number') {
                  grp.options[optIndex].stock_quantity += qty;
                  groupsChanged = true;
                }
              }
            }
          }
        }

        if (variantsChanged || groupsChanged) {
          if (!restoredProducts.some(p => p.id === prod.id)) {
            restoredProducts.push(prod);
          }
        }
      }

      for (const prod of restoredProducts) {
        await sql`
          UPDATE products 
          SET variants = ${JSON.stringify(prod.variants)}::jsonb, customization_groups = ${JSON.stringify(prod.customization_groups)}::jsonb, updated_at = NOW()
          WHERE id = ${prod.id}::uuid
        `;
        if (prod.restaurant_id) {
          import('@/lib/pusher').then(({ pusherServer }) => {
            pusherServer.trigger(`queue-channel-${prod.restaurant_id}`, 'product_updated', prod).catch(() => {});
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.error('Error restoring variant/option stock on cancel:', err);
  }

  // 4. Restore raw ingredient BOM stock from stock_movements
  try {
    const ordRow = await sql`SELECT restaurant_id FROM orders WHERE id = ${orderId} LIMIT 1`;
    if (ordRow.length > 0 && ordRow[0].restaurant_id) {
      const { restoreInventoryForOrder } = await import('@/lib/inventory');
      await restoreInventoryForOrder(pool, ordRow[0].restaurant_id, orderId);
    }
  } catch (invRestoreErr) {
    console.error('Error auto-restoring inventory BOM stock:', invRestoreErr);
  }
}

export async function setOrderPaymentStatus(restaurantId: string, id: string, isPaid: boolean) {
  const rows = await sql`
    UPDATE orders SET is_paid = ${isPaid}, updated_at = NOW() WHERE restaurant_id = ${restaurantId} AND id = ${id} RETURNING *
  `;
  return rows[0];
}

export async function expireOldOrders() {
  // 1. Get IDs of orders to expire based on restaurant-specific business date
  const toExpire = await sql`
    SELECT o.id, o.restaurant_id 
    FROM orders o
    JOIN restaurants r ON r.id = o.restaurant_id
    WHERE o.status IN ('PENDING', 'PREPARING', 'READY')
      AND o.business_date < DATE((CURRENT_TIMESTAMP AT TIME ZONE COALESCE(r.timezone, 'Asia/Kolkata')) - COALESCE(r.rollover_time, '00:00:00')::interval)
  `;

  if (toExpire.length === 0) return { expiredCount: 0 };

  // 2. Cancel them and restore stock
  let expiredCount = 0;
  for (const row of toExpire) {
    try {
      await updateOrderStatus(row.restaurant_id, row.id, 'EXPIRED');
      await restoreOrderStock(row.id);
      expiredCount++;
    } catch (err) {
      console.error(`Failed to expire order ${row.id}:`, err);
    }
  }

  return { expiredCount };
}

// ============================================
// QUEUE QUERIES
// ============================================

export async function getQueueState(restaurantId: string) {
  const rows = await sql`SELECT * FROM queue_state WHERE restaurant_id = ${restaurantId}`;
  if (rows.length === 0) {
    const created = await sql`
      INSERT INTO queue_state (restaurant_id, current_queue_number, last_served_number)
      VALUES (${restaurantId}, 1, 0) RETURNING *
    `;
    return created[0];
  }
  return rows[0];
}

export async function advanceQueue(restaurantId: string) {
  const maxOrderRows = await sql`SELECT MAX(ticket_number) as max_ticket FROM orders JOIN restaurants r ON r.id = orders.restaurant_id WHERE orders.restaurant_id = `;
  const maxTicket = maxOrderRows[0]?.max_ticket || 0;

  const currentState = await sql`SELECT current_queue_number FROM queue_state WHERE restaurant_id = ${restaurantId}`;
  const currentNum = currentState[0]?.current_queue_number || 1;

  if (maxTicket >= 0 && currentNum > maxTicket) {
    throw new Error(`Queue is clear! Highest ticket in the system is #${maxTicket || 0}.`);
  }

  const rows = await sql`
    UPDATE queue_state 
    SET last_served_number = current_queue_number,
        current_queue_number = current_queue_number + 1,
        updated_at = NOW()
    WHERE restaurant_id = ${restaurantId}
    RETURNING *
  `;

  // Note: queue_history also needs restaurant_id if we want multi-tenant tracking. Assuming it has it or doesn't matter for now.
  try {
    await sql`
      INSERT INTO queue_history (restaurant_id, action, queue_number, details_json)
      VALUES (${restaurantId}, 'ADVANCE', ${rows[0].current_queue_number}, '{"source": "admin"}')
    `;
  } catch (e) {
    // fallback if queue_history doesn't have restaurant_id yet
  }
  return rows[0];
}

export async function setQueueNumber(restaurantId: string, number: number) {
  const rows = await sql`
    UPDATE queue_state 
    SET current_queue_number = ${number},
        updated_at = NOW()
    WHERE restaurant_id = ${restaurantId}
    RETURNING *
  `;
  await sql`
    INSERT INTO queue_history (action, queue_number, details_json)
    VALUES ('MANUAL_SET', ${number}, '{"source": "admin"}')
  `;
  return rows[0];
}

export async function getPendingQueueOrders() {
  const rows = await sql`
    SELECT o.*, s.name as staff_name, 
      json_agg(json_build_object(
        'product_name', p.name, 
        'counter', COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen'), 
        'status', COALESCE(oi.status, 'PENDING'),
        'quantity', oi.quantity
      ) ORDER BY oi.id) as items
    FROM orders o LEFT JOIN staffs s ON s.id = o.staff_id
    LEFT JOIN order_items oi ON oi.order_id = o.id
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE o.status IN ('PENDING')
    GROUP BY o.id, s.name
    ORDER BY o.ticket_number ASC
  `;
  return rows;
}

// ============================================
// ANALYTICS QUERIES
// ============================================

export async function getDailyAnalytics(restaurantId: string, dateFrom: string, dateTo: string) {
  const rows = await sql`
    SELECT 
      business_date as date,
      COUNT(*) as total_orders,
      COALESCE(SUM(
        CASE 
          WHEN orders.payment_split IS NOT NULL 
            AND jsonb_typeof(orders.payment_split) = 'object' 
            AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
          THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
          ELSE orders.total_price
        END
      ), 0) as revenue,
      AVG(EXTRACT(EPOCH FROM (COALESCE(served_at, closed_at, updated_at) - COALESCE(pending_at, created_at)))) as avg_wait_time,
      MODE() WITHIN GROUP (ORDER BY EXTRACT(HOUR FROM created_at)) as peak_hour
    FROM orders WHERE restaurant_id = ${restaurantId}
      AND business_date BETWEEN ${dateFrom} AND ${dateTo}
      AND is_paid = true AND status != 'CANCELLED'
    GROUP BY business_date
    ORDER BY business_date ASC
  `;
  return rows;
}

export async function getPeakHours(restaurantId: string, dateFrom: string, dateTo: string) {
  const rows = await sql`
    SELECT 
      EXTRACT(HOUR FROM created_at) as hour,
      COUNT(*) as order_count,
      COALESCE(SUM(
        CASE 
          WHEN orders.payment_split IS NOT NULL 
            AND jsonb_typeof(orders.payment_split) = 'object' 
            AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
          THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
          ELSE orders.total_price
        END
      ), 0) as revenue
    FROM orders WHERE restaurant_id = ${restaurantId}
      AND business_date BETWEEN ${dateFrom} AND ${dateTo}
      AND is_paid = true AND status != 'CANCELLED'
    GROUP BY EXTRACT(HOUR FROM created_at)
    ORDER BY hour ASC
  `;
  return rows;
}

export async function getTopProducts(restaurantId: string, dateFrom: string, dateTo: string, limit = 10) {
  const rows = await sql`
    SELECT 
      p.id as product_id,
      p.name as product_name,
      p.category,
      p.price,
      p.image_url,
      SUM(oi.quantity) as total_quantity,
      SUM(oi.quantity * oi.price_at_purchase) as total_revenue
    FROM order_items oi
    JOIN products p ON p.id = oi.product_id
    JOIN orders o ON o.id = oi.order_id
    WHERE o.restaurant_id = ${restaurantId}
      AND o.business_date BETWEEN ${dateFrom} AND ${dateTo}
      AND o.is_paid = true AND o.status != 'CANCELLED'
    GROUP BY p.id, p.name, p.category, p.price, p.image_url
    ORDER BY total_quantity DESC
    LIMIT ${limit}
  `;
  return rows;
}

export async function getPaymentMethodAnalytics(restaurantId: string, dateFrom: string, dateTo: string) {
  const orders = await sql`
    SELECT 
      COALESCE(NULLIF(UPPER(TRIM(payment_method)), ''), 'PENDING / OTHER') as payment_method,
      payment_split,
      total_price
    FROM orders 
    WHERE restaurant_id = ${restaurantId}
      AND business_date BETWEEN ${dateFrom} AND ${dateTo}
      AND is_paid = true AND status != 'CANCELLED'
  `;

  const breakdown: Record<string, { order_count: number; total_revenue: number }> = {
    CASH: { order_count: 0, total_revenue: 0 },
    UPI: { order_count: 0, total_revenue: 0 },
    CARD: { order_count: 0, total_revenue: 0 },
  };
  const otherBreakdown: Record<string, { order_count: number; total_revenue: number }> = {};

  for (const o of orders) {
    const rawMethod = (o.payment_method || '').trim();
    const totalPrice = Number(o.total_price || 0);

    let split = o.payment_split;
    if (typeof split === 'string') {
      try {
        split = JSON.parse(split);
      } catch {
        split = null;
      }
    }

    if ((!split || typeof split !== 'object') && rawMethod.toUpperCase().startsWith('SPLIT')) {
      const splitObj = { CASH: 0, UPI: 0, CARD: 0 };
      const cashMatch = rawMethod.match(/Cash:\s*₹?([\d.]+)/i);
      if (cashMatch) splitObj.CASH = parseFloat(cashMatch[1]) || 0;
      const upiMatch = rawMethod.match(/UPI:\s*₹?([\d.]+)/i);
      if (upiMatch) splitObj.UPI = parseFloat(upiMatch[1]) || 0;
      const cardMatch = rawMethod.match(/Card:\s*₹?([\d.]+)/i);
      if (cardMatch) splitObj.CARD = parseFloat(cardMatch[1]) || 0;
      if (splitObj.CASH > 0 || splitObj.UPI > 0 || splitObj.CARD > 0) {
        split = splitObj;
      }
    }

    if (split && typeof split === 'object') {
      let allocatedTotal = 0;
      for (const [key, val] of Object.entries(split)) {
        const amt = Number(val) || 0;
        if (amt > 0) {
          allocatedTotal += amt;
          const upperKey = key.toUpperCase();
          if (breakdown[upperKey]) {
            breakdown[upperKey].order_count += 1;
            breakdown[upperKey].total_revenue += amt;
          } else {
            if (!otherBreakdown[upperKey]) {
              otherBreakdown[upperKey] = { order_count: 0, total_revenue: 0 };
            }
            otherBreakdown[upperKey].order_count += 1;
            otherBreakdown[upperKey].total_revenue += amt;
          }
        }
      }
      if (allocatedTotal === 0 && totalPrice > 0) {
        breakdown.CASH.order_count += 1;
        breakdown.CASH.total_revenue += totalPrice;
      }
    } else {
      const upperMethod = rawMethod.toUpperCase();
      if (upperMethod === 'CASH') {
        breakdown.CASH.order_count += 1;
        breakdown.CASH.total_revenue += totalPrice;
      } else if (upperMethod === 'UPI' || upperMethod.includes('QR')) {
        breakdown.UPI.order_count += 1;
        breakdown.UPI.total_revenue += totalPrice;
      } else if (upperMethod === 'CARD') {
        breakdown.CARD.order_count += 1;
        breakdown.CARD.total_revenue += totalPrice;
      } else {
        const key = upperMethod || 'PENDING / OTHER';
        if (!otherBreakdown[key]) {
          otherBreakdown[key] = { order_count: 0, total_revenue: 0 };
        }
        otherBreakdown[key].order_count += 1;
        otherBreakdown[key].total_revenue += totalPrice;
      }
    }
  }

  const results = [
    { payment_method: 'CASH', order_count: breakdown.CASH.order_count, total_revenue: breakdown.CASH.total_revenue },
    { payment_method: 'UPI', order_count: breakdown.UPI.order_count, total_revenue: breakdown.UPI.total_revenue },
    { payment_method: 'CARD', order_count: breakdown.CARD.order_count, total_revenue: breakdown.CARD.total_revenue },
    ...Object.entries(otherBreakdown).map(([method, data]) => ({
      payment_method: method,
      order_count: data.order_count,
      total_revenue: data.total_revenue,
    })),
  ]
    .filter((r) => r.total_revenue > 0 || r.order_count > 0)
    .sort((a, b) => b.total_revenue - a.total_revenue);

  return results;
}

export async function getDashboardStats(restaurantId: string) {
  const statsRows = await sql`
    SELECT 
      COALESCE(SUM(
        CASE 
          WHEN orders.payment_split IS NOT NULL 
            AND jsonb_typeof(orders.payment_split) = 'object' 
            AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
          THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
          ELSE orders.total_price
        END
      ) FILTER (WHERE business_date = (SELECT DATE((CURRENT_TIMESTAMP AT TIME ZONE timezone) - rollover_time::interval) FROM restaurants WHERE id = ${restaurantId}) AND is_paid = true AND status != 'CANCELLED'), 0) as revenue_today,
      COUNT(*) FILTER (WHERE business_date = (SELECT DATE((CURRENT_TIMESTAMP AT TIME ZONE timezone) - rollover_time::interval) FROM restaurants WHERE id = ${restaurantId}) AND is_paid = true AND status != 'CANCELLED') as orders_today,
      COALESCE(AVG(
        CASE 
          WHEN orders.payment_split IS NOT NULL 
            AND jsonb_typeof(orders.payment_split) = 'object' 
            AND (SELECT COALESCE(SUM(value::numeric), 0) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$') > 0
          THEN (SELECT SUM(value::numeric) FROM jsonb_each_text(orders.payment_split) WHERE value ~ '^[0-9]+(\\.[0-9]+)?$')
          ELSE orders.total_price
        END
      ) FILTER (WHERE business_date = (SELECT DATE((CURRENT_TIMESTAMP AT TIME ZONE timezone) - rollover_time::interval) FROM restaurants WHERE id = ${restaurantId}) AND is_paid = true AND status != 'CANCELLED'), 0) as avg_order_value,
      COUNT(*) FILTER (WHERE status = 'PENDING') as pending_orders
    FROM orders WHERE restaurant_id = ${restaurantId}
  `;
  const stockRows = await sql`SELECT COUNT(*) as low_stock_items FROM products WHERE restaurant_id = ${restaurantId} AND status IN ('LOW_STOCK', 'OUT_OF_STOCK') AND is_active = true`;
  const queueRows = await sql`SELECT current_queue_number FROM queue_state WHERE restaurant_id = ${restaurantId}`;

  return {
    revenue_today: parseFloat(statsRows[0].revenue_today || '0'),
    orders_today: parseInt(statsRows[0].orders_today || '0'),
    avg_order_value: parseFloat(statsRows[0].avg_order_value || '0'),
    pending_orders: parseInt(statsRows[0].pending_orders || '0'),
    low_stock_items: parseInt(stockRows[0].low_stock_items || '0'),
    current_queue_number: queueRows[0]?.current_queue_number || 1,
    peak_hour: '1-2 PM',
  };
}

export async function getKitchenSnapshot(restaurantId: string, businessDate?: string) {
  const localTimezone = 'Asia/Kolkata';
  const queryDate = businessDate || new Intl.DateTimeFormat('en-CA', { timeZone: localTimezone }).format(new Date());

  const rows = await sql`
    SELECT
      p.id as product_id,
      p.name as product_name,
      p.category,
      p.image_url,
      p.stock_quantity as current_stock,
      COALESCE(SUM(oi.quantity) FILTER (WHERE UPPER(o.status) = 'PENDING'), 0) as pending_qty,
      COALESCE(SUM(oi.quantity) FILTER (WHERE UPPER(o.status) = 'PREPARING'), 0) as preparing_qty
    FROM order_items oi
    JOIN orders o ON oi.order_id = o.id
    JOIN products p ON oi.product_id = p.id
    WHERE o.restaurant_id = ${restaurantId}
      AND o.business_date = ${queryDate}::date
      AND UPPER(o.status) IN ('PENDING', 'PREPARING')
    GROUP BY p.id, p.name, p.category, p.image_url, p.stock_quantity
    ORDER BY p.name ASC
  `;
  return rows;
}

// ============================================
// COUNTERS QUERIES
// ============================================

export async function getCounters(restaurantId: string) {
  try {
    const rows = await sql`
      SELECT * FROM counters 
      WHERE restaurant_id = ${restaurantId}
      ORDER BY display_order ASC, created_at ASC
    `;
    return rows;
  } catch (err: any) {
    if (err.message?.includes('column') || err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      const rows = await sql`
        SELECT * FROM counters 
        WHERE restaurant_id = ${restaurantId}
        ORDER BY display_order ASC, created_at ASC
      `;
      return rows;
    }
    throw err;
  }
}

export async function getCounterByName(restaurantId: string, name: string) {
  try {
    const rows = await sql`
      SELECT * FROM counters 
      WHERE restaurant_id = ${restaurantId} AND LOWER(TRIM(name)) = LOWER(TRIM(${name}))
      LIMIT 1
    `;
    return rows[0] || null;
  } catch (err: any) {
    if (err.message?.includes('column') || err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      const rows = await sql`
        SELECT * FROM counters 
        WHERE restaurant_id = ${restaurantId} AND LOWER(TRIM(name)) = LOWER(TRIM(${name}))
        LIMIT 1
      `;
      return rows[0] || null;
    }
    return null;
  }
}

export async function createCounter(restaurantId: string, data: {
  name: string;
  code?: string;
  display_order?: number;
  printer_name?: string;
  printer_type?: string;
  printer_address?: string;
}) {
  try {
    const rows = await sql`
      INSERT INTO counters (
        restaurant_id, name, code, display_order, is_active,
        printer_name, printer_type, printer_address
      )
      VALUES (
        ${restaurantId},
        ${data.name},
        ${data.code || null},
        ${data.display_order || 0},
        true,
        ${data.printer_name || 'POS-80C'},
        ${data.printer_type || 'DEFAULT'},
        ${data.printer_address || null}
      )
      RETURNING *
    `;
    return rows[0];
  } catch (err: any) {
    if (err.message?.includes('column') || err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      const rows = await sql`
        INSERT INTO counters (
          restaurant_id, name, code, display_order, is_active,
          printer_name, printer_type, printer_address
        )
        VALUES (
          ${restaurantId},
          ${data.name},
          ${data.code || null},
          ${data.display_order || 0},
          true,
          ${data.printer_name || 'POS-80C'},
          ${data.printer_type || 'DEFAULT'},
          ${data.printer_address || null}
        )
        RETURNING *
      `;
      return rows[0];
    }
    throw err;
  }
}

export async function updateCounter(restaurantId: string, id: string, data: {
  name?: string;
  code?: string;
  display_order?: number;
  is_active?: boolean;
  printer_name?: string;
  printer_type?: string;
  printer_address?: string;
}) {
  const client = await pool.connect();
  try {
    const result = await client.query(
      `
      UPDATE counters SET
        name = COALESCE($1, name),
        code = COALESCE($2, code),
        display_order = COALESCE($3, display_order),
        is_active = COALESCE($4, is_active),
        printer_name = COALESCE($5, printer_name),
        printer_type = COALESCE($6, printer_type),
        printer_address = COALESCE($7, printer_address),
        updated_at = NOW()
      WHERE id = $8 AND restaurant_id = $9
      RETURNING *
      `,
      [
        data.name ?? null,
        data.code ?? null,
        data.display_order ?? null,
        data.is_active ?? null,
        data.printer_name ?? null,
        data.printer_type ?? null,
        data.printer_address ?? null,
        id,
        restaurantId
      ]
    );
    return result.rows[0] || null;
  } catch (err: any) {
    if (err.message?.includes('column') || err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      const result = await client.query(
        `
        UPDATE counters SET
          name = COALESCE($1, name),
          code = COALESCE($2, code),
          display_order = COALESCE($3, display_order),
          is_active = COALESCE($4, is_active),
          printer_name = COALESCE($5, printer_name),
          printer_type = COALESCE($6, printer_type),
          printer_address = COALESCE($7, printer_address),
          updated_at = NOW()
        WHERE id = $8 AND restaurant_id = $9
        RETURNING *
        `,
        [
          data.name ?? null,
          data.code ?? null,
          data.display_order ?? null,
          data.is_active ?? null,
          data.printer_name ?? null,
          data.printer_type ?? null,
          data.printer_address ?? null,
          id,
          restaurantId
        ]
      );
      return result.rows[0] || null;
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteCounter(restaurantId: string, id: string) {
  const result = await pool.query(
    `DELETE FROM counters WHERE id = $1 AND restaurant_id = $2`,
    [id, restaurantId]
  );
  return result.rowCount ? result.rowCount > 0 : false;
}

// ============================================
// CATEGORY QUERIES
// ============================================

export async function getCategories(restaurantId?: string) {
  try {
    if (restaurantId) {
      // 1. Auto-sync any product categories that haven't been added to categories table yet
      await sql`
        INSERT INTO categories (restaurant_id, name, sort_order)
        SELECT 
          p.restaurant_id,
          TRIM(p.category) as name,
          COALESCE((SELECT MAX(sort_order) FROM categories WHERE restaurant_id = p.restaurant_id), 0) + 10 as sort_order
        FROM products p
        WHERE p.restaurant_id = ${restaurantId}
          AND p.category IS NOT NULL 
          AND TRIM(p.category) != ''
          AND NOT EXISTS (
            SELECT 1 FROM categories c 
            WHERE c.restaurant_id = p.restaurant_id 
              AND LOWER(c.name) = LOWER(TRIM(p.category))
          )
        GROUP BY p.restaurant_id, TRIM(p.category)
        ON CONFLICT DO NOTHING
      `;

      // 2. Fetch all categories for this restaurant ordered by sort_order
      const rows = await sql`
        SELECT * FROM categories 
        WHERE restaurant_id = ${restaurantId} 
        ORDER BY sort_order ASC, name ASC
      `;
      return rows;
    } else {
      return [];
    }
  } catch (err) {
    console.warn('⚠️ categories table fetch failed, falling back to products table categories:', err);
    return [];
  }
}

export async function createCategory(name: string, restaurantId?: string) {
  let nextOrder = 10;
  if (restaurantId) {
    const maxRes = await sql`SELECT COALESCE(MAX(sort_order), 0) as max_order FROM categories WHERE restaurant_id = ${restaurantId}`;
    nextOrder = (Number(maxRes[0]?.max_order) || 0) + 10;
  }

  if (restaurantId) {
    const rows = await sql`
      INSERT INTO categories (restaurant_id, name, sort_order) 
      VALUES (${restaurantId}, ${name}, ${nextOrder})
      ON CONFLICT (restaurant_id, name) DO UPDATE SET name = EXCLUDED.name
      RETURNING *
    `;
    return rows[0];
  } else {
    const rows = await sql`
      INSERT INTO categories (name, sort_order) 
      VALUES (${name}, ${nextOrder})
      RETURNING *
    `;
    return rows[0];
  }
}

export async function reorderCategories(restaurantId: string, categoryId: string, direction: 'up' | 'down') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Get current list of categories sorted by sort_order
    const res = await client.query(
      `SELECT id, name, sort_order FROM categories WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC`,
      [restaurantId]
    );
    const categories = res.rows;

    const targetIdx = categories.findIndex(c => c.id === categoryId);
    if (targetIdx === -1) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Category not found' };
    }

    const swapIdx = direction === 'up' ? targetIdx - 1 : targetIdx + 1;
    if (swapIdx < 0 || swapIdx >= categories.length) {
      await client.query('ROLLBACK');
      return { success: true, categories }; // Already at top/bottom limit
    }

    const targetCat = categories[targetIdx];
    const swapCat = categories[swapIdx];

    // Swap sort_orders in a single transaction
    await client.query(
      `UPDATE categories SET sort_order = $1 WHERE id = $2 AND restaurant_id = $3`,
      [swapCat.sort_order, targetCat.id, restaurantId]
    );
    await client.query(
      `UPDATE categories SET sort_order = $1 WHERE id = $2 AND restaurant_id = $3`,
      [targetCat.sort_order, swapCat.id, restaurantId]
    );

    // If both had identical sort_orders, reassign clean sequential sort_orders (10, 20, 30...)
    if (targetCat.sort_order === swapCat.sort_order) {
      // Re-sort with swapped elements
      const reordered = [...categories];
      reordered[targetIdx] = swapCat;
      reordered[swapIdx] = targetCat;

      for (let i = 0; i < reordered.length; i++) {
        await client.query(
          `UPDATE categories SET sort_order = $1 WHERE id = $2 AND restaurant_id = $3`,
          [(i + 1) * 10, reordered[i].id, restaurantId]
        );
      }
    }

    await client.query('COMMIT');

    const updatedRes = await client.query(
      `SELECT * FROM categories WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC`,
      [restaurantId]
    );
    return { success: true, categories: updatedRes.rows };
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error('❌ Error reordering categories:', err);
    return { success: false, error: err.message || 'Failed to reorder categories' };
  } finally {
    client.release();
  }
}

export async function updateCategorySequence(restaurantId: string, orderedCategoryIds: string[]) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let i = 0; i < orderedCategoryIds.length; i++) {
      await client.query(
        `UPDATE categories SET sort_order = $1 WHERE id = $2 AND restaurant_id = $3`,
        [(i + 1) * 10, orderedCategoryIds[i], restaurantId]
      );
    }
    await client.query('COMMIT');

    const updatedRes = await client.query(
      `SELECT * FROM categories WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC`,
      [restaurantId]
    );
    return { success: true, categories: updatedRes.rows };
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error('❌ Error updating category sequence:', err);
    return { success: false, error: err.message || 'Failed to update category sequence' };
  } finally {
    client.release();
  }
}

export async function deleteCategory(restaurantId: string, categoryId: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const catRes = await client.query(
      `SELECT id, name FROM categories WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
      [categoryId, restaurantId]
    );

    if (catRes.rows.length === 0) {
      throw new Error('Category not found');
    }

    const categoryName = catRes.rows[0].name;

    // Delete category
    await client.query(
      `DELETE FROM categories WHERE id = $1 AND restaurant_id = $2`,
      [categoryId, restaurantId]
    );

    // Reassign products in this category to 'General' so auto-sync won't recreate it
    await client.query(
      `UPDATE products 
       SET category = 'General', updated_at = NOW() 
       WHERE restaurant_id = $1 AND LOWER(TRIM(category)) = LOWER(TRIM($2))`,
      [restaurantId, categoryName]
    );

    await client.query('COMMIT');
    return { success: true, deletedName: categoryName };
  } catch (err: any) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}


// ============================================
// USER QUERIES
// ============================================

export function normalizePhoneNumber(phone: string): string {
  if (!phone) return '';
  let cleaned = phone.trim().replace(/[^\d]/g, '');
  if (cleaned.length === 12 && cleaned.startsWith('91')) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.length === 11 && cleaned.startsWith('0')) {
    cleaned = cleaned.slice(1);
  }
  return cleaned;
}

export async function getUserByPhone(phone: string) {
  if (!phone) return null;
  const norm = normalizePhoneNumber(phone);
  const rawClean = phone.trim();
  const rows = await sql`
    SELECT * FROM users 
    WHERE phone = ${rawClean}
       OR phone = ${norm}
       OR phone = ${'+91' + norm}
       OR phone = ${'91' + norm}
       OR REPLACE(REPLACE(REPLACE(phone, '+', ''), ' ', ''), '-', '') LIKE ${'%' + (norm || rawClean)}
    ORDER BY created_at ASC 
    LIMIT 1
  `;
  return rows[0] || null;
}

export async function createUser(phone: string, name?: string) {
  if (!phone) return null;
  const norm = normalizePhoneNumber(phone);
  const phoneToStore = norm.length === 10 ? norm : phone.trim();

  const existing = await getUserByPhone(phone);
  if (existing) {
    if (name && name.trim()) {
      const updated = await sql`
        UPDATE users 
        SET name = COALESCE(${name.trim()}, name),
            phone = ${phoneToStore}
        WHERE id = ${existing.id}
        RETURNING *
      `;
      return updated[0] || existing;
    }
    return existing;
  }

  const rows = await sql`
    INSERT INTO users (phone, name) VALUES (${phoneToStore}, ${name?.trim() || null})
    ON CONFLICT (phone) DO UPDATE SET name = COALESCE(EXCLUDED.name, users.name)
    RETURNING *
  `;
  return rows[0];
}

export async function getUserByEmail(email: string) {
  const rows = await sql`SELECT * FROM users WHERE email = ${email} LIMIT 1`;
  return rows[0] || null;
}

// ============================================
// ADMIN QUERIES
// ============================================

export async function getAdminByEmail(email: string) {
  const rows = await sql`SELECT * FROM admins WHERE email = ${email} LIMIT 1`;
  return rows[0] || null;
}

// ============================================
// ROLES & PERMISSIONS QUERIES
// ============================================

export async function seedDefaultRoles(restaurantId: string) {
  try {
    const existing = await sql`SELECT id, name FROM roles WHERE restaurant_id = ${restaurantId}`;
    if (existing.length === 0) {
      const defaultRoles = [
        { name: 'Waiter', description: 'Floor staff handling dine-in tables, table orders, and checking active orders', permissions: JSON.stringify(['pos', 'orders', 'tables']), default_order_status: 'READY' },
        { name: 'Kitchen Staff', description: 'Kitchen and chef display for viewing and preparing live orders', permissions: JSON.stringify(['orders']), default_order_status: 'PREPARING' },
        { name: 'Cashier', description: 'Counter staff managing billing, POS orders, tables, and daily sales reports', permissions: JSON.stringify(['pos', 'orders', 'tables', 'analytics']), default_order_status: 'ALL' },
        { name: 'Manager', description: 'General manager overseeing operations, menu items, inventory, analytics, and staff', permissions: JSON.stringify(['pos', 'orders', 'tables', 'products', 'inventory', 'analytics', 'staff']), default_order_status: 'ALL' },
      ];

      for (const r of defaultRoles) {
        await sql`
          INSERT INTO roles (restaurant_id, name, description, permissions, default_order_status, is_default)
          VALUES (${restaurantId}, ${r.name}, ${r.description}, ${r.permissions}::jsonb, ${r.default_order_status}, true)
          ON CONFLICT (restaurant_id, name) DO NOTHING
        `;
      }
    }

    // Auto-link any existing staff without role_id to a matching role or Waiter by default
    const unlinkedStaff = await sql`SELECT id, role FROM staffs WHERE restaurant_id = ${restaurantId} AND role_id IS NULL`;
    if (unlinkedStaff.length > 0) {
      const allRoles = await sql`SELECT id, LOWER(name) as name_lower FROM roles WHERE restaurant_id = ${restaurantId}`;
      for (const st of unlinkedStaff) {
        const staffRoleLower = (st.role || '').toLowerCase();
        let matchedRole = allRoles.find((r: any) => r.name_lower === staffRoleLower || r.name_lower.includes(staffRoleLower));
        if (!matchedRole) {
          matchedRole = allRoles.find((r: any) => r.name_lower.includes('waiter')) || allRoles[0];
        }
        if (matchedRole) {
          await sql`UPDATE staffs SET role_id = ${matchedRole.id} WHERE id = ${st.id}`;
        }
      }
    }
  } catch (err) {
    console.error('Error seeding default roles:', err);
  }
}

export async function getRoles(restaurantId: string) {
  try {
    await seedDefaultRoles(restaurantId);
    return await sql`
      SELECT r.id, r.restaurant_id, r.name, r.description, r.permissions, r.default_order_status, r.is_default, r.created_at, r.updated_at,
             COUNT(s.id)::integer as staff_count
      FROM roles r
      LEFT JOIN staffs s ON s.role_id = r.id
      WHERE r.restaurant_id = ${restaurantId}
      GROUP BY r.id
      ORDER BY r.is_default DESC, r.name ASC
    `;
  } catch (err: any) {
    if (err.message?.includes('roles') || err.message?.includes('does not exist') || err.message?.includes('default_order_status')) {
      await runAutoMigration(sql);
      await seedDefaultRoles(restaurantId);
      return await sql`
        SELECT r.id, r.restaurant_id, r.name, r.description, r.permissions, r.default_order_status, r.is_default, r.created_at, r.updated_at,
               COUNT(s.id)::integer as staff_count
        FROM roles r
        LEFT JOIN staffs s ON s.role_id = r.id
        WHERE r.restaurant_id = ${restaurantId}
        GROUP BY r.id
        ORDER BY r.is_default DESC, r.name ASC
      `;
    }
    throw err;
  }
}

export async function getRoleById(restaurantId: string, id: string) {
  const rows = await sql`SELECT * FROM roles WHERE restaurant_id = ${restaurantId} AND id = ${id} LIMIT 1`;
  return rows[0] || null;
}

export async function createRole(restaurantId: string, data: { name: string; description?: string; permissions: string[]; default_order_status?: string }) {
  const permissionsJson = JSON.stringify(data.permissions || []);
  const defStatus = data.default_order_status || 'PREPARING';
  const rows = await sql`
    INSERT INTO roles (restaurant_id, name, description, permissions, default_order_status, is_default)
    VALUES (${restaurantId}, ${data.name.trim()}, ${data.description?.trim() || null}, ${permissionsJson}::jsonb, ${defStatus}, false)
    RETURNING id, name, description, permissions, default_order_status, is_default, created_at, updated_at
  `;
  return rows[0];
}

export async function updateRole(restaurantId: string, id: string, data: { name?: string; description?: string; permissions?: string[]; default_order_status?: string }) {
  const existing = await getRoleById(restaurantId, id);
  if (!existing) throw new Error('Role not found');

  const permissionsJson = data.permissions ? JSON.stringify(data.permissions) : null;

  const rows = await sql`
    UPDATE roles SET
      name = COALESCE(${data.name ? data.name.trim() : null}, name),
      description = COALESCE(${data.description !== undefined ? data.description.trim() : null}, description),
      permissions = COALESCE(${permissionsJson}::jsonb, permissions),
      default_order_status = COALESCE(${data.default_order_status !== undefined ? data.default_order_status : null}, default_order_status),
      updated_at = NOW()
    WHERE restaurant_id = ${restaurantId} AND id = ${id}
    RETURNING id, name, description, permissions, default_order_status, is_default, created_at, updated_at
  `;

  if (data.name) {
    await sql`UPDATE staffs SET role = ${data.name.trim()} WHERE role_id = ${id}`;
  }

  return rows[0];
}

export async function deleteRole(restaurantId: string, id: string) {
  const staffCountRows = await sql`SELECT COUNT(*)::integer as count FROM staffs WHERE restaurant_id = ${restaurantId} AND role_id = ${id}`;
  if (staffCountRows[0].count > 0) {
    throw new Error(`Cannot delete role because ${staffCountRows[0].count} staff member(s) are currently assigned to it. Please reassign them first.`);
  }
  await sql`DELETE FROM roles WHERE restaurant_id = ${restaurantId} AND id = ${id}`;
}

// ============================================
// STAFF QUERIES
// ============================================

export async function getStaffs(restaurantId: string) {
  try {
    await seedDefaultRoles(restaurantId);
    return await sql`
      SELECT s.id, s.name, s.email, s.phone, s.role, s.role_id, s.is_active, s.created_at, s.updated_at,
             r.name as role_name, r.permissions as role_permissions, r.default_order_status as role_default_order_status
      FROM staffs s
      LEFT JOIN roles r ON r.id = s.role_id
      WHERE s.restaurant_id = ${restaurantId}
      ORDER BY s.created_at DESC
    `;
  } catch (err: any) {
    if (err.message?.includes('roles') || err.message?.includes('role_id') || err.message?.includes('default_order_status')) {
      await runAutoMigration(sql);
      return await sql`
        SELECT s.id, s.name, s.email, s.phone, s.role, s.role_id, s.is_active, s.created_at, s.updated_at,
               r.name as role_name, r.permissions as role_permissions, r.default_order_status as role_default_order_status
        FROM staffs s
        LEFT JOIN roles r ON r.id = s.role_id
        WHERE s.restaurant_id = ${restaurantId}
        ORDER BY s.created_at DESC
      `;
    }
    throw err;
  }
}

export async function getStaffByEmail(email: string) {
  try {
    const rows = await sql`
      SELECT s.*, r.name as role_name, r.permissions as role_permissions, r.default_order_status as role_default_order_status
      FROM staffs s
      LEFT JOIN roles r ON r.id = s.role_id
      WHERE s.email = ${email}
      LIMIT 1
    `;
    return rows[0] || null;
  } catch (err: any) {
    const rows = await sql`SELECT * FROM staffs WHERE email = ${email} LIMIT 1`;
    return rows[0] || null;
  }
}

export async function getStaffById(restaurantId: string, id: string) {
  const rows = await sql`
    SELECT s.*, r.name as role_name, r.permissions as role_permissions, r.default_order_status as role_default_order_status
    FROM staffs s
    LEFT JOIN roles r ON r.id = s.role_id
    WHERE s.restaurant_id = ${restaurantId} AND s.id = ${id}
    LIMIT 1
  `;
  return rows[0] || null;
}

export async function createStaff(restaurantId: string, data: { name: string; email: string; phone?: string; password?: string; role?: string; role_id?: string; is_active?: boolean }) {
  // Limit staff creation per restaurant to 6
  const limit = 6;
  const countRows = await sql`SELECT COUNT(*)::integer as count FROM staffs WHERE restaurant_id = ${restaurantId}`;
  if (countRows[0].count >= limit) {
    throw new Error(`Staff limit reached (max ${limit} staff members per restaurant)`);
  }

  let roleName = data.role || 'STAFF';
  let roleId = data.role_id || null;

  if (roleId) {
    const roleRows = await sql`SELECT id, name FROM roles WHERE restaurant_id = ${restaurantId} AND id = ${roleId} LIMIT 1`;
    if (roleRows[0]) {
      roleName = roleRows[0].name;
    }
  }

  const rows = await sql`
    INSERT INTO staffs (restaurant_id, name, email, phone, password, role, role_id, is_active) 
    VALUES (${restaurantId}, ${data.name}, ${data.email}, ${data.phone || null}, ${data.password || null}, ${roleName}, ${roleId}, ${data.is_active !== false}) 
    RETURNING id, name, email, phone, role, role_id, is_active
  `;
  return rows[0];
}

export async function updateStaff(restaurantId: string, id: string, data: Partial<{ name: string; email: string; phone: string; password?: string; role: string; role_id: string; is_active: boolean }>) {
  if (data.is_active === true) {
    const activeCountRows = await sql`SELECT COUNT(*)::integer as count FROM staffs WHERE restaurant_id = ${restaurantId} AND is_active = true AND id != ${id}`;
    if (activeCountRows[0].count >= 6) {
      throw new Error(`Active staff limit reached (max 6 active/online staff members allowed)`);
    }
  }

  let roleName = data.role;
  if (data.role_id) {
    const roleRows = await sql`SELECT id, name FROM roles WHERE restaurant_id = ${restaurantId} AND id = ${data.role_id} LIMIT 1`;
    if (roleRows[0]) {
      roleName = roleRows[0].name;
    }
  }

  const safePassword = (data.password && typeof data.password === 'string' && data.password.trim()) ? data.password.trim() : null;

  const rows = await sql`
    UPDATE staffs SET
      name = COALESCE(${data.name ?? null}, name),
      email = COALESCE(${data.email ?? null}, email),
      phone = COALESCE(${data.phone ?? null}, phone),
      password = COALESCE(${safePassword}, password),
      role = COALESCE(${roleName ?? null}, role),
      role_id = COALESCE(${data.role_id ?? null}, role_id),
      is_active = COALESCE(${data.is_active ?? null}, is_active),
      updated_at = NOW()
    WHERE restaurant_id = ${restaurantId} AND id = ${id}
    RETURNING id, name, email, phone, role, role_id, is_active
  `;
  return rows[0];
}

export async function deleteStaff(restaurantId: string, id: string) {
  await sql`DELETE FROM staffs WHERE restaurant_id = ${restaurantId} AND id = ${id}`;
}

// ============================================
// OTP BILLING QUERIES
// ============================================

export async function incrementOtpCount(phone: string, restaurantId?: string) {
  const localTimezone = 'Asia/Kolkata';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: localTimezone }).format(new Date());

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Ensure tables exist and are properly migrated before inserting (safety net for un-migrated databases)
    await client.query(`
      CREATE TABLE IF NOT EXISTS otp_logs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE,
        phone TEXT NOT NULL,
        sent_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        status TEXT DEFAULT 'SENT',
        business_date DATE DEFAULT CURRENT_DATE
      )
    `);

    await client.query(`ALTER TABLE otp_logs ADD COLUMN IF NOT EXISTS business_date DATE DEFAULT CURRENT_DATE`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS daily_otp_stats (
        date DATE PRIMARY KEY,
        count INTEGER DEFAULT 0,
        cost NUMERIC(10, 2) DEFAULT 0.00,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Migration logic: Ensure correct constraints for multi-tenant daily_otp_stats
    await client.query(`ALTER TABLE daily_otp_stats DROP CONSTRAINT IF EXISTS daily_otp_stats_pkey CASCADE`);
    await client.query(`ALTER TABLE daily_otp_stats ADD COLUMN IF NOT EXISTS id SERIAL PRIMARY KEY`);
    await client.query(`ALTER TABLE daily_otp_stats ADD COLUMN IF NOT EXISTS restaurant_id UUID`);

    // Add unique constraint if it doesn't exist
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'unique_date_restaurant'
        ) THEN
          ALTER TABLE daily_otp_stats ADD CONSTRAINT unique_date_restaurant UNIQUE (date, restaurant_id);
        END IF;
      END $$;
    `);

    let businessDateQuery = 'CURRENT_DATE';
    if (restaurantId) {
      businessDateQuery = '(SELECT DATE((CURRENT_TIMESTAMP AT TIME ZONE timezone) - rollover_time::interval) FROM restaurants WHERE id = $2)';
    }

    // 1. Log the specific OTP request (normalize phone)
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const normalizedPhone = cleanPhone.length === 10 ? `+91${cleanPhone}` : phone;

    const logRes = await client.query(`
      INSERT INTO otp_logs (phone, sent_at, restaurant_id, business_date)
      VALUES ($1, CURRENT_TIMESTAMP, $2, ${businessDateQuery})
      RETURNING id, business_date
    `, [normalizedPhone, restaurantId || null]);

    const logId = logRes.rows[0].id;
    const businessDate = logRes.rows[0].business_date;

    // 2. Increment daily aggregation (Concurrency Safe via ON CONFLICT)
    if (restaurantId) {
      // Use the named constraint 'unique_date_restaurant' or fallback to implicit if created manually elsewhere
      // Actually, standard PG ON CONFLICT (date, restaurant_id) works as long as the unique constraint exists.
      await client.query(`
        INSERT INTO daily_otp_stats (date, count, cost, restaurant_id)
        VALUES ($1::date, 1, 0.50, $2)
        ON CONFLICT (date, restaurant_id) DO UPDATE 
        SET count = daily_otp_stats.count + 1,
            cost = (daily_otp_stats.count + 1) * 0.50,
            updated_at = NOW()
      `, [businessDate, restaurantId]);

      // 3. Trigger billing transaction inside the same DB transaction
      try {
        const { BillingService } = await import('@/modules/billing/billing.service');
        await BillingService.processOTPBilling(client, restaurantId, logId);
      } catch (billingErr) {
        console.error("❌ Billing processing failed for OTP:", billingErr);
      }
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}


export async function getOtpStats(dateFrom: string, dateTo: string, restaurantId?: string) {
  if (restaurantId) {
    return await sql`
      SELECT * FROM daily_otp_stats 
      WHERE date BETWEEN ${dateFrom}::date AND ${dateTo}::date
        AND restaurant_id = ${restaurantId}
      ORDER BY date ASC
    `;
  }
  return await sql`
    SELECT * FROM daily_otp_stats 
    WHERE date BETWEEN ${dateFrom}::date AND ${dateTo}::date
      AND restaurant_id IS NULL
    ORDER BY date ASC
  `;
}

export async function autoCloseRestaurants() {
  const client = await pool.connect();
  try {
    await client.query(`ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS last_auto_closed_date DATE`);

    const result = await client.query(`
      UPDATE restaurants 
      SET is_service_active = false,
          last_auto_closed_date = DATE((CURRENT_TIMESTAMP AT TIME ZONE COALESCE(timezone, 'Asia/Kolkata')) - COALESCE(rollover_time, '00:00:00')::interval)
      WHERE 
        is_service_active = true 
        AND (
          last_auto_closed_date IS NULL OR 
          last_auto_closed_date < DATE((CURRENT_TIMESTAMP AT TIME ZONE COALESCE(timezone, 'Asia/Kolkata')) - COALESCE(rollover_time, '00:00:00')::interval)
        )
      RETURNING id
    `);

    return { closedCount: result.rowCount };
  } catch (err) {
    console.error('Failed to auto-close restaurants:', err);
    return { closedCount: 0 };
  } finally {
    client.release();
  }
}

// ============================================
// CLOUD PRINT JOBS & AGENT HEARTBEAT QUERIES
// ============================================

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createPrintJob(restaurantId: string, data: {
  order_id?: string;
  ticket_number?: number;
  counter_name?: string;
  printer_name?: string;
  raw_base64: string;
}) {
  const validOrderId = data.order_id && UUID_REGEX.test(data.order_id) ? data.order_id : null;
  try {
    const rows = await sql`
      INSERT INTO print_jobs (restaurant_id, order_id, ticket_number, counter_name, printer_name, raw_base64, status)
      VALUES (${restaurantId}, ${validOrderId}, ${data.ticket_number || null}, ${data.counter_name || null}, ${data.printer_name || 'POS-80C'}, ${data.raw_base64}, 'PENDING')
      RETURNING *
    `;
    return rows[0];
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      const rows = await sql`
        INSERT INTO print_jobs (restaurant_id, order_id, ticket_number, counter_name, printer_name, raw_base64, status)
        VALUES (${restaurantId}, ${validOrderId}, ${data.ticket_number || null}, ${data.counter_name || null}, ${data.printer_name || 'POS-80C'}, ${data.raw_base64}, 'PENDING')
        RETURNING *
      `;
      return rows[0];
    }
    throw err;
  }
}

export async function getPendingPrintJobs(restaurantId: string) {
  try {
    const rows = await sql`
      SELECT * FROM print_jobs
      WHERE restaurant_id = ${restaurantId} AND status = 'PENDING'
      ORDER BY created_at ASC
      LIMIT 10
    `;
    return rows;
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return [];
    }
    throw err;
  }
}

export async function getPrintJobById(restaurantId: string, jobId: string) {
  try {
    const rows = await sql`
      SELECT * FROM print_jobs
      WHERE id = ${jobId} AND restaurant_id = ${restaurantId}
      LIMIT 1
    `;
    return rows[0] || null;
  } catch (err: any) {
    return null;
  }
}

export async function completePrintJob(restaurantId: string, jobId: string) {
  try {
    const rows = await sql`
      UPDATE print_jobs
      SET status = 'COMPLETED', printed_at = NOW()
      WHERE id = ${jobId} AND restaurant_id = ${restaurantId}
      RETURNING id
    `;
    return rows[0];
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return null;
    }
    throw err;
  }
}

export async function updateAgentHeartbeat(restaurantId: string, printerName = 'POS-80C', ipAddress = '') {
  try {
    const rows = await sql`
      INSERT INTO print_agent_heartbeats (restaurant_id, printer_name, ip_address, last_heartbeat)
      VALUES (${restaurantId}, ${printerName}, ${ipAddress}, NOW())
      ON CONFLICT (restaurant_id) DO UPDATE
      SET printer_name = ${printerName}, ip_address = ${ipAddress}, last_heartbeat = NOW()
      RETURNING *
    `;
    return rows[0];
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      const rows = await sql`
        INSERT INTO print_agent_heartbeats (restaurant_id, printer_name, ip_address, last_heartbeat)
        VALUES (${restaurantId}, ${printerName}, ${ipAddress}, NOW())
        ON CONFLICT (restaurant_id) DO UPDATE
        SET printer_name = ${printerName}, ip_address = ${ipAddress}, last_heartbeat = NOW()
        RETURNING *
      `;
      return rows[0];
    }
    throw err;
  }
}

export async function getAgentHeartbeat(restaurantId: string) {
  try {
    const rows = await sql`
      SELECT *, 
        CASE WHEN last_heartbeat > NOW() - INTERVAL '15 seconds' THEN true ELSE false END as is_online,
        EXTRACT(EPOCH FROM (NOW() - last_heartbeat))::integer as seconds_ago
      FROM print_agent_heartbeats
      WHERE restaurant_id = ${restaurantId}
      LIMIT 1
    `;
    return rows[0] || null;
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return null;
    }
    return null;
  }
}

// ============================================================================
// LOYALTY SYSTEM HELPERS
// ============================================================================

export async function getLoyaltySettings(restaurantId: string) {
  try {
    let rows = await sql`
      SELECT ls.*, 
             p.name AS punch_card_product_name, 
             p.price AS punch_card_product_price, 
             p.image_url AS punch_card_product_image_url
      FROM loyalty_settings ls
      LEFT JOIN products p ON p.id = ls.punch_card_product_id
      WHERE ls.restaurant_id = ${restaurantId} LIMIT 1
    `;
    if (rows.length === 0) {
      rows = await sql`
        INSERT INTO loyalty_settings (
          restaurant_id, is_enabled, points_earning_rate, points_redemption_rate_points,
          points_redemption_rate_amount, points_expiry_type, points_expiry_days,
          min_order_amount, visit_milestone_count, visit_reward_type, visit_reward_value,
          loyalty_mode, punch_card_reward_type, punch_card_reward_value
        ) VALUES (${restaurantId}, true, 0.1000, 100, 50.00, 'NEVER', 365, 0.00, 5, 'DISCOUNT_AMOUNT', '100', 'POINTS', 'FREE_ITEM', '100')
        ON CONFLICT (restaurant_id) DO NOTHING
        RETURNING *
      `;
      if (rows.length === 0) {
        rows = await sql`
          SELECT ls.*, 
                 p.name AS punch_card_product_name, 
                 p.price AS punch_card_product_price, 
                 p.image_url AS punch_card_product_image_url
          FROM loyalty_settings ls
          LEFT JOIN products p ON p.id = ls.punch_card_product_id
          WHERE ls.restaurant_id = ${restaurantId} LIMIT 1
        `;
      }
    }
    return rows[0] || null;
  } catch (err: any) {
    if (err.message?.includes('does not exist') || err.message?.includes('column')) {
      await runAutoMigration(sql);
      return null;
    }
    throw err;
  }
}

export async function updateLoyaltySettings(restaurantId: string, data: {
  is_enabled?: boolean;
  points_earning_rate?: number;
  points_redemption_rate_points?: number;
  points_redemption_rate_amount?: number;
  points_expiry_type?: string;
  points_expiry_days?: number;
  min_order_amount?: number;
  visit_milestone_count?: number;
  visit_reward_type?: string;
  visit_reward_value?: string;
  loyalty_mode?: string;
  punch_card_reward_type?: string;
  punch_card_reward_value?: string;
  punch_card_product_id?: string | null;
}) {
  try {
    const rows = await sql`
      INSERT INTO loyalty_settings (
        restaurant_id, is_enabled, points_earning_rate, points_redemption_rate_points,
        points_redemption_rate_amount, points_expiry_type, points_expiry_days,
        min_order_amount, visit_milestone_count, visit_reward_type, visit_reward_value,
        loyalty_mode, punch_card_reward_type, punch_card_reward_value, punch_card_product_id, updated_at
      ) VALUES (
        ${restaurantId},
        COALESCE(${data.is_enabled ?? true}, true),
        COALESCE(${data.points_earning_rate ?? 0.1}, 0.1),
        COALESCE(${data.points_redemption_rate_points ?? 100}, 100),
        COALESCE(${data.points_redemption_rate_amount ?? 50}, 50),
        COALESCE(${data.points_expiry_type ?? 'NEVER'}, 'NEVER'),
        COALESCE(${data.points_expiry_days ?? 365}, 365),
        COALESCE(${data.min_order_amount ?? 0}, 0),
        COALESCE(${data.visit_milestone_count ?? 5}, 5),
        COALESCE(${data.visit_reward_type ?? 'DISCOUNT_AMOUNT'}, 'DISCOUNT_AMOUNT'),
        COALESCE(${data.visit_reward_value ?? '100'}, '100'),
        COALESCE(${data.loyalty_mode ?? 'POINTS'}, 'POINTS'),
        COALESCE(${data.punch_card_reward_type ?? 'FREE_ITEM'}, 'FREE_ITEM'),
        COALESCE(${data.punch_card_reward_value ?? '100'}, '100'),
        ${data.punch_card_product_id || null},
        NOW()
      )
      ON CONFLICT (restaurant_id) DO UPDATE SET
        is_enabled = EXCLUDED.is_enabled,
        points_earning_rate = EXCLUDED.points_earning_rate,
        points_redemption_rate_points = EXCLUDED.points_redemption_rate_points,
        points_redemption_rate_amount = EXCLUDED.points_redemption_rate_amount,
        points_expiry_type = EXCLUDED.points_expiry_type,
        points_expiry_days = EXCLUDED.points_expiry_days,
        min_order_amount = EXCLUDED.min_order_amount,
        visit_milestone_count = EXCLUDED.visit_milestone_count,
        visit_reward_type = EXCLUDED.visit_reward_type,
        visit_reward_value = EXCLUDED.visit_reward_value,
        loyalty_mode = EXCLUDED.loyalty_mode,
        punch_card_reward_type = EXCLUDED.punch_card_reward_type,
        punch_card_reward_value = EXCLUDED.punch_card_reward_value,
        punch_card_product_id = EXCLUDED.punch_card_product_id,
        updated_at = NOW()
      RETURNING *
    `;
    return rows[0];
  } catch (err: any) {
    if (err.message?.includes('does not exist') || err.message?.includes('column')) {
      await runAutoMigration(sql);
      return null;
    }
    throw err;
  }
}

export function isValidLoyaltyPhone(phone?: string | null): phone is string {
  if (!phone) return false;
  // Strip all non-digit characters
  const digits = phone.replace(/\D/g, '');
  // A valid phone number must have at least 10 digits
  if (digits.length < 10) return false;
  // Extract last 10 digits
  const last10 = digits.slice(-10);
  // Reject all zeroes (e.g. 0000000000, +910000000000)
  if (/^0+$/.test(last10)) return false;
  // Reject identical repeating digits (e.g. 1111111111, 9999999999)
  if (/^(\d)\1{9}$/.test(last10)) return false;
  // Reject placeholder phone numbers containing '0000000000'
  if (phone.includes('0000000000')) return false;
  return true;
}

export async function cleanupDummyLoyaltyProfiles(restaurantId: string) {
  try {
    const dummyRecords = await sql`
      SELECT cl.id, cl.user_id, u.phone, u.name
      FROM customer_loyalty cl
      JOIN users u ON u.id = cl.user_id
      WHERE cl.restaurant_id = ${restaurantId}
        AND (
          u.phone IS NULL OR
          u.phone LIKE '%0000000000%' OR
          u.phone = '+910000000000' OR
          u.phone = '0000000000' OR
          LENGTH(REGEXP_REPLACE(u.phone, '\\D', '', 'g')) < 10 OR
          RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) = '0000000000' OR
          u.name ILIKE 'Table %'
        )
    `;

    for (const rec of dummyRecords) {
      await deleteCustomerLoyaltyProfile(restaurantId, rec.id);
    }
  } catch (err) {
    console.error('Error cleaning up dummy loyalty profiles:', err);
  }
}

export async function mergeDuplicateCustomerLoyalty(restaurantId: string) {
  try {
    const records = await sql`
      SELECT cl.*, u.phone, u.name
      FROM customer_loyalty cl
      JOIN users u ON u.id = cl.user_id
      WHERE cl.restaurant_id = ${restaurantId}
      ORDER BY cl.created_at ASC
    `;

    const groups = new Map<string, any[]>();
    for (const rec of records) {
      if (!isValidLoyaltyPhone(rec.phone)) continue;
      const norm = normalizePhoneNumber(rec.phone || '');
      if (!norm) continue;
      if (!groups.has(norm)) {
        groups.set(norm, []);
      }
      groups.get(norm)!.push(rec);
    }

    for (const [norm, items] of groups.entries()) {
      if (items.length <= 1) continue;

      const primary = items[0];
      let sumBalance = Number(primary.points_balance || 0);
      let sumEarned = Number(primary.total_points_earned || 0);
      let sumRedeemed = Number(primary.total_points_redeemed || 0);
      let sumVisits = Number(primary.total_visits || 0);
      let sumSpent = Number(primary.total_spent || 0);
      let bestName = (primary.name && primary.name !== 'System Admin') ? primary.name : '';

      for (let i = 1; i < items.length; i++) {
        const dup = items[i];
        sumBalance += Number(dup.points_balance || 0);
        sumEarned += Number(dup.total_points_earned || 0);
        sumRedeemed += Number(dup.total_points_redeemed || 0);
        sumVisits += Number(dup.total_visits || 0);
        sumSpent += Number(dup.total_spent || 0);
        if (dup.name && dup.name !== 'System Admin' && (!bestName || dup.name.length > bestName.length)) {
          bestName = dup.name;
        }

        // Re-point transactions and orders
        await sql`UPDATE loyalty_transactions SET customer_loyalty_id = ${primary.id}, user_id = ${primary.user_id} WHERE customer_loyalty_id = ${dup.id} OR user_id = ${dup.user_id}`;
        await sql`UPDATE orders SET user_id = ${primary.user_id} WHERE user_id = ${dup.user_id}`;

        // Delete duplicate customer loyalty record & duplicate user
        await sql`DELETE FROM customer_loyalty WHERE id = ${dup.id}`;
        if (dup.user_id !== primary.user_id) {
          await sql`DELETE FROM users WHERE id = ${dup.user_id}`;
        }
      }

      // Update primary user & loyalty totals
      const cleanPhone = norm.length === 10 ? norm : primary.phone;
      if (bestName) {
        await sql`UPDATE users SET phone = ${cleanPhone}, name = ${bestName} WHERE id = ${primary.user_id}`;
      } else {
        await sql`UPDATE users SET phone = ${cleanPhone} WHERE id = ${primary.user_id}`;
      }

      const milestoneCount = 5;
      const progress = sumVisits % milestoneCount;
      const unlocked = Math.floor(sumVisits / milestoneCount);

      await sql`
        UPDATE customer_loyalty
        SET points_balance = ${sumBalance},
            total_points_earned = ${sumEarned},
            total_points_redeemed = ${sumRedeemed},
            total_visits = ${sumVisits},
            visit_progress = ${progress},
            rewards_unlocked = ${unlocked},
            total_spent = ${sumSpent},
            updated_at = NOW()
        WHERE id = ${primary.id}
      `;
    }
  } catch (err) {
    console.error('Error merging duplicate customer loyalty records:', err);
  }
}

export async function getLoyaltyCustomersList(
  restaurantId: string,
  search?: string,
  page: number = 1,
  limit: number = 50
) {
  try {
    // Clean up any dummy/table loyalty profiles (e.g. Table 1, +910000000000)
    await cleanupDummyLoyaltyProfiles(restaurantId);
    // Merge duplicate customer accounts
    await mergeDuplicateCustomerLoyalty(restaurantId);

    const safeLimit = Math.max(1, Number(limit) || 50);
    const safePage = Math.max(1, Number(page) || 1);
    const offset = (safePage - 1) * safeLimit;

    let rowsQuery;
    let countQuery;

    if (search && search.trim() !== '') {
      const searchTrimmed = search.trim().toLowerCase();
      const rawDigits = search.replace(/\D/g, '');
      const last10Digits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;
      const searchPattern = `%${searchTrimmed}%`;
      const digitsPattern = last10Digits ? `%${last10Digits}%` : searchPattern;

      countQuery = sql`
        SELECT COUNT(*)::int as total
        FROM customer_loyalty cl
        JOIN users u ON u.id = cl.user_id
        WHERE cl.restaurant_id = ${restaurantId}
          AND u.phone IS NOT NULL
          AND u.phone NOT LIKE '%0000000000%'
          AND u.phone != '+910000000000'
          AND u.phone != '0000000000'
          AND LENGTH(REGEXP_REPLACE(u.phone, '\\D', '', 'g')) >= 10
          AND RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) != '0000000000'
          AND NOT (u.name ILIKE 'Table %' AND u.phone LIKE '%0000000000%')
          AND (
            LOWER(u.name) LIKE ${searchPattern} OR 
            LOWER(u.phone) LIKE ${searchPattern} OR
            LOWER(u.phone) LIKE ${digitsPattern} OR
            RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) LIKE ${digitsPattern}
          )
      `;

      rowsQuery = sql`
        SELECT 
          cl.id, cl.user_id, cl.restaurant_id, cl.points_balance, cl.total_points_earned,
          cl.total_points_redeemed, cl.total_visits, cl.visit_progress, cl.rewards_unlocked,
          cl.total_spent, cl.last_visit_at, cl.created_at,
          u.name, u.phone
        FROM customer_loyalty cl
        JOIN users u ON u.id = cl.user_id
        WHERE cl.restaurant_id = ${restaurantId}
          AND u.phone IS NOT NULL
          AND u.phone NOT LIKE '%0000000000%'
          AND u.phone != '+910000000000'
          AND u.phone != '0000000000'
          AND LENGTH(REGEXP_REPLACE(u.phone, '\\D', '', 'g')) >= 10
          AND RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) != '0000000000'
          AND NOT (u.name ILIKE 'Table %' AND u.phone LIKE '%0000000000%')
          AND (
            LOWER(u.name) LIKE ${searchPattern} OR 
            LOWER(u.phone) LIKE ${searchPattern} OR
            LOWER(u.phone) LIKE ${digitsPattern} OR
            RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) LIKE ${digitsPattern}
          )
        ORDER BY cl.last_visit_at DESC NULLS LAST, cl.created_at DESC
        LIMIT ${safeLimit} OFFSET ${offset}
      `;
    } else {
      countQuery = sql`
        SELECT COUNT(*)::int as total
        FROM customer_loyalty cl
        JOIN users u ON u.id = cl.user_id
        WHERE cl.restaurant_id = ${restaurantId}
          AND u.phone IS NOT NULL
          AND u.phone NOT LIKE '%0000000000%'
          AND u.phone != '+910000000000'
          AND u.phone != '0000000000'
          AND LENGTH(REGEXP_REPLACE(u.phone, '\\D', '', 'g')) >= 10
          AND RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) != '0000000000'
          AND NOT (u.name ILIKE 'Table %' AND u.phone LIKE '%0000000000%')
      `;

      rowsQuery = sql`
        SELECT 
          cl.id, cl.user_id, cl.restaurant_id, cl.points_balance, cl.total_points_earned,
          cl.total_points_redeemed, cl.total_visits, cl.visit_progress, cl.rewards_unlocked,
          cl.total_spent, cl.last_visit_at, cl.created_at,
          u.name, u.phone
        FROM customer_loyalty cl
        JOIN users u ON u.id = cl.user_id
        WHERE cl.restaurant_id = ${restaurantId}
          AND u.phone IS NOT NULL
          AND u.phone NOT LIKE '%0000000000%'
          AND u.phone != '+910000000000'
          AND u.phone != '0000000000'
          AND LENGTH(REGEXP_REPLACE(u.phone, '\\D', '', 'g')) >= 10
          AND RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) != '0000000000'
          AND NOT (u.name ILIKE 'Table %' AND u.phone LIKE '%0000000000%')
        ORDER BY cl.last_visit_at DESC NULLS LAST, cl.created_at DESC
        LIMIT ${safeLimit} OFFSET ${offset}
      `;
    }

    const [rows, countRes] = await Promise.all([rowsQuery, countQuery]);
    const totalRecords = Number(countRes[0]?.total || 0);
    const totalPages = Math.ceil(totalRecords / safeLimit) || 1;

    return {
      customers: rows,
      totalRecords,
      totalPages,
      currentPage: safePage,
      pageSize: safeLimit,
    };
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return { customers: [], totalRecords: 0, totalPages: 1, currentPage: 1, pageSize: limit };
    }
    throw err;
  }
}

export async function getOrCreateCustomerLoyaltyByPhone(restaurantId: string, phone: string, name?: string) {
  try {
    if (!isValidLoyaltyPhone(phone)) {
      return null;
    }

    let user = await getUserByPhone(phone);
    if (!user) {
      user = await createUser(phone, name);
    }

    let rows = await sql`
      SELECT cl.*, u.name, u.phone
      FROM customer_loyalty cl
      JOIN users u ON u.id = cl.user_id
      WHERE cl.restaurant_id = ${restaurantId} AND cl.user_id = ${user.id}
      LIMIT 1
    `;

    if (rows.length === 0) {
      rows = await sql`
        INSERT INTO customer_loyalty (user_id, restaurant_id, points_balance, total_visits, visit_progress, rewards_unlocked)
        VALUES (${user.id}, ${restaurantId}, 0, 0, 0, 0)
        ON CONFLICT (restaurant_id, user_id) DO UPDATE SET updated_at = NOW()
        RETURNING *
      `;
      rows[0].name = user.name;
      rows[0].phone = user.phone;
    }

    return rows[0];
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return null;
    }
    throw err;
  }
}

export async function adjustCustomerPoints(restaurantId: string, customerLoyaltyId: string, pointsDelta: number, reason?: string) {
  try {
    const loyaltyRecord = await sql`
      SELECT * FROM customer_loyalty WHERE id = ${customerLoyaltyId} AND restaurant_id = ${restaurantId} LIMIT 1
    `;
    if (loyaltyRecord.length === 0) throw new Error('Customer loyalty record not found');

    const rec = loyaltyRecord[0];
    const currentBalance = Number(rec.points_balance || 0);

    if (pointsDelta < 0 && Math.abs(pointsDelta) > currentBalance) {
      throw new Error(`Cannot deduct ${Math.abs(pointsDelta)} points. Customer only has ${currentBalance} points available.`);
    }

    const newBalance = currentBalance + pointsDelta;

    const updated = await sql`
      UPDATE customer_loyalty
      SET points_balance = ${newBalance},
          updated_at = NOW()
      WHERE id = ${customerLoyaltyId} AND restaurant_id = ${restaurantId}
      RETURNING *
    `;

    await sql`
      INSERT INTO loyalty_transactions (restaurant_id, customer_loyalty_id, user_id, transaction_type, points_delta, visit_delta, notes)
      VALUES (${restaurantId}, ${customerLoyaltyId}, ${rec.user_id}, 'MANUAL_ADJUSTMENT', ${pointsDelta}, 0, ${reason || 'Manual admin adjustment'})
    `;

    return updated[0];
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return null;
    }
    throw err;
  }
}

export async function deleteCustomerLoyaltyProfile(restaurantId: string, customerLoyaltyId: string) {
  try {
    const rec = await sql`
      SELECT * FROM customer_loyalty WHERE id = ${customerLoyaltyId} AND restaurant_id = ${restaurantId} LIMIT 1
    `;
    if (rec.length === 0) return false;

    const userId = rec[0].user_id;

    await sql`DELETE FROM loyalty_transactions WHERE customer_loyalty_id = ${customerLoyaltyId} OR (user_id = ${userId} AND restaurant_id = ${restaurantId})`;
    await sql`DELETE FROM customer_loyalty WHERE id = ${customerLoyaltyId} AND restaurant_id = ${restaurantId}`;

    if (userId) {
      const orders = await sql`SELECT id FROM orders WHERE user_id = ${userId} LIMIT 1`;
      if (orders.length === 0) {
        await sql`DELETE FROM users WHERE id = ${userId}`;
      }
    }

    return true;
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return false;
    }
    throw err;
  }
}

export async function getLoyaltyRewards(
  restaurantId: string,
  page: number = 1,
  limit: number = 50
) {
  try {
    const safeLimit = Math.max(1, Number(limit) || 50);
    const safePage = Math.max(1, Number(page) || 1);
    const offset = (safePage - 1) * safeLimit;

    const countQuery = sql`
      SELECT COUNT(*)::int as total FROM loyalty_rewards WHERE restaurant_id = ${restaurantId}
    `;

    const rowsQuery = sql`
      SELECT * FROM loyalty_rewards 
      WHERE restaurant_id = ${restaurantId}
      ORDER BY is_active DESC, points_required ASC
      LIMIT ${safeLimit} OFFSET ${offset}
    `;

    const [rows, countRes] = await Promise.all([rowsQuery, countQuery]);
    const totalRecords = Number(countRes[0]?.total || 0);
    const totalPages = Math.ceil(totalRecords / safeLimit) || 1;

    return {
      rewards: rows,
      totalRecords,
      totalPages,
      currentPage: safePage,
      pageSize: safeLimit,
    };
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return { rewards: [], totalRecords: 0, totalPages: 1, currentPage: 1, pageSize: limit };
    }
    throw err;
  }
}

export async function createLoyaltyReward(restaurantId: string, rewardData: {
  name: string;
  points_required: number;
  reward_type: string;
  discount_value?: number;
  selected_product_ids?: string[];
  min_purchase_amount?: number;
  valid_until?: string | null;
}) {
  try {
    const selectedIdsJson = JSON.stringify(rewardData.selected_product_ids || []);
    const validUntilVal = rewardData.valid_until ? new Date(rewardData.valid_until).toISOString() : null;

    const rows = await sql`
      INSERT INTO loyalty_rewards (
        restaurant_id, name, points_required, reward_type, discount_value,
        selected_product_ids, min_purchase_amount, valid_until, is_active
      ) VALUES (
        ${restaurantId},
        ${rewardData.name},
        ${rewardData.points_required},
        ${rewardData.reward_type},
        ${rewardData.discount_value ?? 0},
        ${selectedIdsJson}::jsonb,
        ${rewardData.min_purchase_amount ?? 0},
        ${validUntilVal},
        true
      )
      RETURNING *
    `;
    return rows[0];
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return null;
    }
    throw err;
  }
}

export async function updateLoyaltyReward(restaurantId: string, rewardId: string, rewardData: {
  name?: string;
  points_required?: number;
  reward_type?: string;
  discount_value?: number;
  selected_product_ids?: string[];
  min_purchase_amount?: number;
  valid_until?: string | null;
  is_active?: boolean;
}) {
  try {
    const existing = await sql`
      SELECT * FROM loyalty_rewards WHERE id = ${rewardId} AND restaurant_id = ${restaurantId} LIMIT 1
    `;
    if (existing.length === 0) throw new Error('Reward not found');

    const ex = existing[0];
    const selectedIdsJson = JSON.stringify(rewardData.selected_product_ids ?? ex.selected_product_ids ?? []);
    const validUntilVal = rewardData.valid_until !== undefined
      ? (rewardData.valid_until ? new Date(rewardData.valid_until).toISOString() : null)
      : ex.valid_until;

    const rows = await sql`
      UPDATE loyalty_rewards
      SET name = ${rewardData.name ?? ex.name},
          points_required = ${rewardData.points_required ?? ex.points_required},
          reward_type = ${rewardData.reward_type ?? ex.reward_type},
          discount_value = ${rewardData.discount_value ?? ex.discount_value},
          selected_product_ids = ${selectedIdsJson}::jsonb,
          min_purchase_amount = ${rewardData.min_purchase_amount ?? ex.min_purchase_amount},
          valid_until = ${validUntilVal},
          is_active = ${rewardData.is_active ?? ex.is_active},
          updated_at = NOW()
      WHERE id = ${rewardId} AND restaurant_id = ${restaurantId}
      RETURNING *
    `;
    return rows[0];
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return null;
    }
    throw err;
  }
}

export async function deleteLoyaltyReward(restaurantId: string, rewardId: string) {
  try {
    await sql`
      DELETE FROM loyalty_rewards WHERE id = ${rewardId} AND restaurant_id = ${restaurantId}
    `;
    return true;
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return false;
    }
    throw err;
  }
}

export async function getLoyaltyTransactionsList(
  restaurantId: string,
  page: number = 1,
  limit: number = 50,
  transactionType?: string
) {
  try {
    const safeLimit = Math.max(1, Number(limit) || 50);
    const safePage = Math.max(1, Number(page) || 1);
    const offset = (safePage - 1) * safeLimit;

    let countQuery;
    let rowsQuery;

    if (transactionType && transactionType !== 'ALL') {
      countQuery = sql`
        SELECT COUNT(*)::int as total
        FROM loyalty_transactions lt
        JOIN users u ON u.id = lt.user_id
        WHERE lt.restaurant_id = ${restaurantId}
          AND lt.transaction_type = ${transactionType}
      `;

      rowsQuery = sql`
        SELECT 
          lt.id, lt.transaction_type, lt.points_delta, lt.visit_delta, lt.notes, lt.created_at,
          u.name as customer_name, u.phone,
          o.ticket_number
        FROM loyalty_transactions lt
        JOIN users u ON u.id = lt.user_id
        LEFT JOIN orders o ON o.id = lt.order_id
        WHERE lt.restaurant_id = ${restaurantId}
          AND lt.transaction_type = ${transactionType}
        ORDER BY lt.created_at DESC
        LIMIT ${safeLimit} OFFSET ${offset}
      `;
    } else {
      countQuery = sql`
        SELECT COUNT(*)::int as total
        FROM loyalty_transactions lt
        JOIN users u ON u.id = lt.user_id
        WHERE lt.restaurant_id = ${restaurantId}
      `;

      rowsQuery = sql`
        SELECT 
          lt.id, lt.transaction_type, lt.points_delta, lt.visit_delta, lt.notes, lt.created_at,
          u.name as customer_name, u.phone,
          o.ticket_number
        FROM loyalty_transactions lt
        JOIN users u ON u.id = lt.user_id
        LEFT JOIN orders o ON o.id = lt.order_id
        WHERE lt.restaurant_id = ${restaurantId}
        ORDER BY lt.created_at DESC
        LIMIT ${safeLimit} OFFSET ${offset}
      `;
    }

    const [rows, countRes] = await Promise.all([rowsQuery, countQuery]);
    const totalRecords = Number(countRes[0]?.total || 0);
    const totalPages = Math.ceil(totalRecords / safeLimit) || 1;

    return {
      transactions: rows,
      totalRecords,
      totalPages,
      currentPage: safePage,
      pageSize: safeLimit,
    };
  } catch (err: any) {
    if (err.message?.includes('does not exist')) {
      await runAutoMigration(sql);
      return { transactions: [], totalRecords: 0, totalPages: 1, currentPage: 1, pageSize: limit };
    }
    throw err;
  }
}

export async function syncAllCompletedOrdersToLoyalty(restaurantId: string) {
  try {
    const orders = await sql`
      SELECT id, customer_name, phone, user_id, total_price, status, is_paid
      FROM orders
      WHERE restaurant_id = ${restaurantId}
        AND (is_paid = true OR status IN ('CLOSED', 'COMPLETED'))
    `;

    for (const ord of orders) {
      const phone = ord.phone;
      const amount = Number(ord.total_price || 0);
      await processLoyaltyForCompletedOrder(restaurantId, ord.id, phone, amount);
    }
  } catch (err) {
    console.error('Error syncing completed orders to loyalty:', err);
  }
}

export async function processLoyaltyForCompletedOrder(restaurantId: string, orderId: string, customerPhone?: string | null, totalAmount?: number) {
  try {
    const settings = await getLoyaltySettings(restaurantId);
    if (!settings || !settings.is_enabled) return;

    // Check if points already earned for this order (idempotency check)
    const existingTx = await sql`
      SELECT id FROM loyalty_transactions
      WHERE restaurant_id = ${restaurantId} AND order_id = ${orderId} AND transaction_type = 'EARN_POINTS'
      LIMIT 1
    `;
    if (existingTx.length > 0) return;

    let phone = customerPhone;
    let amount = totalAmount;
    let userId: string | null = null;
    let customerName: string | null = null;

    const orderRes = await sql`
      SELECT customer_name, phone, user_id, total_price 
      FROM orders 
      WHERE id = ${orderId} AND restaurant_id = ${restaurantId} 
      LIMIT 1
    `;
    if (orderRes.length > 0) {
      phone = phone || orderRes[0].phone;
      amount = amount ?? Number(orderRes[0].total_price || 0);
      userId = orderRes[0].user_id || null;
      customerName = orderRes[0].customer_name || null;
    }

    if (!phone && !userId) return;

    let customerLoyalty;
    if (phone) {
      customerLoyalty = await getOrCreateCustomerLoyaltyByPhone(restaurantId, phone, customerName || undefined);
    } else if (userId) {
      const rows = await sql`
        SELECT cl.*, u.name, u.phone FROM customer_loyalty cl JOIN users u ON u.id = cl.user_id WHERE cl.restaurant_id = ${restaurantId} AND cl.user_id = ${userId} LIMIT 1
      `;
      customerLoyalty = rows[0];
    }

    if (!customerLoyalty) return;

    // Lock customer loyalty FOR UPDATE to prevent race conditions on concurrent calls
    const clLock = await sql`SELECT * FROM customer_loyalty WHERE id = ${customerLoyalty.id} FOR UPDATE`;
    if (clLock.length === 0) return;

    // Re-check idempotency under lock
    const lockedEarnCheck = await sql`
      SELECT id FROM loyalty_transactions
      WHERE restaurant_id = ${restaurantId} AND order_id = ${orderId} AND transaction_type = 'EARN_POINTS'
      LIMIT 1
    `;
    if (lockedEarnCheck.length > 0) return;

    const validAmount = Number(amount || 0);

    if (settings.min_order_amount && validAmount < Number(settings.min_order_amount)) {
      return;
    }

    const rate = Number(settings.points_earning_rate || 0.1);
    const pointsEarned = Math.floor(validAmount * rate);

    const milestoneTarget = Number(settings.visit_milestone_count || 5);
    const currentCl = clLock[0];
    let newVisitProgress = Number(currentCl.visit_progress || 0) + 1;
    let newTotalVisits = Number(currentCl.total_visits || 0) + 1;
    let newRewardsUnlocked = Number(currentCl.rewards_unlocked || 0);
    let visitRewardEarned = false;

    if (newVisitProgress >= milestoneTarget) {
      newVisitProgress = newVisitProgress % milestoneTarget;
      newRewardsUnlocked += 1;
      visitRewardEarned = true;
    }

    const newPointsBalance = Number(currentCl.points_balance || 0) + pointsEarned;
    const newTotalEarned = Number(currentCl.total_points_earned || 0) + pointsEarned;
    const newTotalSpent = Number(currentCl.total_spent || 0) + validAmount;

    await sql`
      UPDATE customer_loyalty
      SET points_balance = ${newPointsBalance},
          total_points_earned = ${newTotalEarned},
          total_visits = ${newTotalVisits},
          visit_progress = ${newVisitProgress},
          rewards_unlocked = ${newRewardsUnlocked},
          total_spent = ${newTotalSpent},
          last_visit_at = NOW(),
          updated_at = NOW()
      WHERE id = ${customerLoyalty.id} AND restaurant_id = ${restaurantId}
    `;

    if (pointsEarned > 0) {
      await sql`
        INSERT INTO loyalty_transactions (restaurant_id, customer_loyalty_id, user_id, order_id, transaction_type, points_delta, visit_delta, notes)
        VALUES (${restaurantId}, ${customerLoyalty.id}, ${customerLoyalty.user_id}, ${orderId}, 'EARN_POINTS', ${pointsEarned}, 0, ${`Earned ${pointsEarned} points for order`})
        ON CONFLICT (order_id, transaction_type) WHERE order_id IS NOT NULL AND transaction_type IN ('EARN_POINTS', 'REVERSAL_REFUND', 'REFUND_REDEEM_POINTS', 'REFUND_REDEEM_VISIT') DO NOTHING
      `;
    }

    await sql`
      INSERT INTO loyalty_transactions (restaurant_id, customer_loyalty_id, user_id, order_id, transaction_type, points_delta, visit_delta, notes)
      VALUES (${restaurantId}, ${customerLoyalty.id}, ${customerLoyalty.user_id}, ${orderId}, 'EARN_VISIT', 0, 1, ${visitRewardEarned ? `Visit ${newTotalVisits} recorded! Reward unlocked!` : `Visit ${newTotalVisits} recorded`})
    `;
  } catch (err) {
    console.error('Error processing loyalty for completed order:', err);
  }
}

export async function processLoyaltyForCancelledOrder(restaurantId: string, orderId: string) {
  try {
    const isUuid = (str?: string | null) => Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

    // 1. Fetch order details to know customer phone, total_price, user_id, loyalty_reward_id, and created_at
    const orderRes = await sql`
      SELECT id, phone, total_price, user_id, loyalty_reward_id, created_at FROM orders
      WHERE restaurant_id = ${restaurantId} AND id = ${orderId}
      LIMIT 1
    `;
    const order = orderRes.length > 0 ? orderRes[0] : null;
    if (!order) return;

    // 2. Fetch all loyalty transactions recorded for this order
    const orderTransactions = await sql`
      SELECT * FROM loyalty_transactions
      WHERE restaurant_id = ${restaurantId} AND order_id = ${orderId}
    `;

    // 3. Find customer loyalty profile
    let customerLoyaltyId = orderTransactions[0]?.customer_loyalty_id;
    let userId = orderTransactions[0]?.user_id || order?.user_id;

    if (!customerLoyaltyId && order?.phone) {
      const cl = await getOrCreateCustomerLoyaltyByPhone(restaurantId, order.phone);
      if (cl) {
        customerLoyaltyId = cl.id;
        userId = cl.user_id;
      }
    }

    if (!customerLoyaltyId) return;

    let redeemPointsTx = orderTransactions.find((t: any) => t.transaction_type === 'REDEEM_POINTS');
    let redeemVisitTx = orderTransactions.find((t: any) => t.transaction_type === 'REDEEM_VISIT');
    const earnPointsTx = orderTransactions.find((t: any) => t.transaction_type === 'EARN_POINTS');
    const earnVisitTx = orderTransactions.find((t: any) => t.transaction_type === 'EARN_VISIT');

    // Check if reversals/refunds were already processed for this order (idempotency)
    const hasPointsEarnReversal = orderTransactions.some((t: any) => t.transaction_type === 'REVERSAL_REFUND');
    const hasVisitEarnReversal = orderTransactions.some((t: any) => t.transaction_type === 'REVERSAL_VISIT');
    const hasPointsRedeemRefund = orderTransactions.some((t: any) => t.transaction_type === 'REFUND_REDEEM_POINTS');
    const hasVisitRedeemRefund = orderTransactions.some((t: any) => t.transaction_type === 'REFUND_REDEEM_VISIT');

    // If order had a loyalty redemption but no transaction was directly tagged with order_id,
    // search for an unlinked redeem transaction from this customer around the same time (within 1 hour)
    if (!redeemPointsTx && !redeemVisitTx && (!hasPointsRedeemRefund || !hasVisitRedeemRefund)) {
      const orderCreatedTime = order.created_at ? new Date(order.created_at) : new Date();
      const minTime = new Date(orderCreatedTime.getTime() - 60 * 60 * 1000).toISOString();
      const maxTime = new Date(orderCreatedTime.getTime() + 60 * 60 * 1000).toISOString();

      let unlinkedTx: any[] = [];
      if (order.loyalty_reward_id) {
        if (isUuid(order.loyalty_reward_id)) {
          unlinkedTx = await sql`
            SELECT * FROM loyalty_transactions
            WHERE restaurant_id = ${restaurantId}
              AND customer_loyalty_id = ${customerLoyaltyId}
              AND transaction_type = 'REDEEM_POINTS'
              AND order_id IS NULL
              AND reward_id = ${order.loyalty_reward_id}::uuid
            ORDER BY ABS(EXTRACT(EPOCH FROM (created_at - ${order.created_at}::timestamptz))) ASC
            LIMIT 1
          `;
        } else if (order.loyalty_reward_id === 'PUNCH_CARD_REWARD' || order.loyalty_reward_id === 'punch_card') {
          unlinkedTx = await sql`
            SELECT * FROM loyalty_transactions
            WHERE restaurant_id = ${restaurantId}
              AND customer_loyalty_id = ${customerLoyaltyId}
              AND transaction_type = 'REDEEM_VISIT'
              AND order_id IS NULL
            ORDER BY ABS(EXTRACT(EPOCH FROM (created_at - ${order.created_at}::timestamptz))) ASC
            LIMIT 1
          `;
        }
      }

      if (unlinkedTx.length === 0) {
        unlinkedTx = await sql`
          SELECT * FROM loyalty_transactions
          WHERE restaurant_id = ${restaurantId}
            AND customer_loyalty_id = ${customerLoyaltyId}
            AND transaction_type IN ('REDEEM_POINTS', 'REDEEM_VISIT')
            AND order_id IS NULL
            AND created_at >= ${minTime}::timestamptz
            AND created_at <= ${maxTime}::timestamptz
          ORDER BY ABS(EXTRACT(EPOCH FROM (created_at - ${order.created_at}::timestamptz))) ASC
          LIMIT 1
        `;
      }

      if (unlinkedTx.length > 0) {
        if (unlinkedTx[0].transaction_type === 'REDEEM_POINTS') {
          redeemPointsTx = unlinkedTx[0];
        } else if (unlinkedTx[0].transaction_type === 'REDEEM_VISIT') {
          redeemVisitTx = unlinkedTx[0];
        }
      }
    }

    // Load customer loyalty balance FOR UPDATE to prevent race conditions
    const clRes = await sql`SELECT * FROM customer_loyalty WHERE id = ${customerLoyaltyId} FOR UPDATE`;
    if (clRes.length === 0) return;
    const cl = clRes[0];

    // Re-check order transactions under lock to guarantee strict idempotency against concurrent cancellation events
    const lockedTxs = await sql`
      SELECT transaction_type FROM loyalty_transactions
      WHERE restaurant_id = ${restaurantId} AND order_id = ${orderId}
    `;
    const lockedPointsEarnReversed = lockedTxs.some((t: any) => t.transaction_type === 'REVERSAL_REFUND');
    const lockedVisitEarnReversed = lockedTxs.some((t: any) => t.transaction_type === 'REVERSAL_VISIT');
    const lockedPointsRedeemRefunded = lockedTxs.some((t: any) => t.transaction_type === 'REFUND_REDEEM_POINTS');
    const lockedVisitRedeemRefunded = lockedTxs.some((t: any) => t.transaction_type === 'REFUND_REDEEM_VISIT');

    let currentBalance = Number(cl.points_balance || 0);
    let totalEarned = Number(cl.total_points_earned || 0);
    let totalRedeemed = Number(cl.total_points_redeemed || 0);
    let totalVisits = Number(cl.total_visits || 0);
    let visitProgress = Number(cl.visit_progress || 0);
    let rewardsUnlocked = Number(cl.rewards_unlocked || 0);
    let totalSpent = Number(cl.total_spent || 0);

    let balanceChanged = false;

    // --- 1. REVERSE EARNED POINTS (Points given are taken back) ---
    if (earnPointsTx && !hasPointsEarnReversal && !lockedPointsEarnReversed) {
      const earnedDelta = Math.abs(Number(earnPointsTx.points_delta || 0));
      if (earnedDelta > 0) {
        currentBalance = Math.max(0, currentBalance - earnedDelta);
        totalEarned = Math.max(0, totalEarned - earnedDelta);
        balanceChanged = true;

        await sql`
          INSERT INTO loyalty_transactions (
            restaurant_id, customer_loyalty_id, user_id, order_id, transaction_type, points_delta, visit_delta, notes
          ) VALUES (
            ${restaurantId}, ${customerLoyaltyId}, ${userId}, ${orderId}, 'REVERSAL_REFUND', ${-earnedDelta}, 0,
            'Order cancelled - earned points taken back'
          )
          ON CONFLICT (order_id, transaction_type) WHERE order_id IS NOT NULL AND transaction_type IN ('EARN_POINTS', 'REVERSAL_REFUND', 'REFUND_REDEEM_POINTS', 'REFUND_REDEEM_VISIT') DO NOTHING
        `;
      }
    }

    // --- 2. REVERSE EARNED VISIT & SPENT ---
    if (earnVisitTx && !hasVisitEarnReversal && !lockedVisitEarnReversed) {
      totalVisits = Math.max(0, totalVisits - 1);
      if (visitProgress > 0) {
        visitProgress = visitProgress - 1;
      } else if (rewardsUnlocked > 0) {
        rewardsUnlocked = rewardsUnlocked - 1;
      }
      balanceChanged = true;

      await sql`
        INSERT INTO loyalty_transactions (
          restaurant_id, customer_loyalty_id, user_id, order_id, transaction_type, points_delta, visit_delta, notes
        ) VALUES (
          ${restaurantId}, ${customerLoyaltyId}, ${userId}, ${orderId}, 'REVERSAL_VISIT', 0, -1,
          'Order cancelled - earned visit reversed'
        )
      `;
    }

    if ((earnPointsTx && !lockedPointsEarnReversed) || (earnVisitTx && !lockedVisitEarnReversed)) {
      const orderAmount = Number(order?.total_price || 0);
      if (orderAmount > 0) {
        totalSpent = Math.max(0, totalSpent - orderAmount);
        balanceChanged = true;
      }
    }

    // --- 3. REFUND REDEEMED POINTS (Points redeemed are refunded) ---
    if (redeemPointsTx && !hasPointsRedeemRefund && !lockedPointsRedeemRefunded) {
      const redeemedDelta = Math.abs(Number(redeemPointsTx.points_delta || 0));
      if (redeemedDelta > 0) {
        currentBalance = currentBalance + redeemedDelta;
        totalRedeemed = Math.max(0, totalRedeemed - redeemedDelta);
        balanceChanged = true;

        await sql`
          INSERT INTO loyalty_transactions (
            restaurant_id, customer_loyalty_id, user_id, order_id, reward_id, transaction_type, points_delta, visit_delta, notes
          ) VALUES (
            ${restaurantId}, ${customerLoyaltyId}, ${userId}, ${orderId}, ${redeemPointsTx.reward_id || null}, 'REFUND_REDEEM_POINTS', ${redeemedDelta}, 0,
            ${`Order cancelled - refunded ${redeemedDelta} redeemed points`}
          )
          ON CONFLICT (order_id, transaction_type) WHERE order_id IS NOT NULL AND transaction_type IN ('EARN_POINTS', 'REVERSAL_REFUND', 'REFUND_REDEEM_POINTS', 'REFUND_REDEEM_VISIT') DO NOTHING
        `;

        if (!redeemPointsTx.order_id) {
          await sql`UPDATE loyalty_transactions SET order_id = ${orderId} WHERE id = ${redeemPointsTx.id}`;
        }
      }
    } else if (!redeemPointsTx && order?.loyalty_reward_id && !hasPointsRedeemRefund && !lockedPointsRedeemRefunded) {
      // Fallback: If reward is known from order.loyalty_reward_id, look up points required
      if (isUuid(order.loyalty_reward_id)) {
        const rewardRow = await sql`
          SELECT points_required, name FROM loyalty_rewards WHERE id = ${order.loyalty_reward_id} LIMIT 1
        `;
        if (rewardRow.length > 0 && Number(rewardRow[0].points_required) > 0) {
          const pts = Number(rewardRow[0].points_required);
          currentBalance = currentBalance + pts;
          totalRedeemed = Math.max(0, totalRedeemed - pts);
          balanceChanged = true;

          await sql`
            INSERT INTO loyalty_transactions (
              restaurant_id, customer_loyalty_id, user_id, order_id, reward_id, transaction_type, points_delta, visit_delta, notes
            ) VALUES (
              ${restaurantId}, ${customerLoyaltyId}, ${userId}, ${orderId}, ${order.loyalty_reward_id}, 'REFUND_REDEEM_POINTS', ${pts}, 0,
              ${`Order cancelled - refunded ${pts} redeemed points for ${rewardRow[0].name || 'reward'}`}
            )
            ON CONFLICT (order_id, transaction_type) WHERE order_id IS NOT NULL AND transaction_type IN ('EARN_POINTS', 'REVERSAL_REFUND', 'REFUND_REDEEM_POINTS', 'REFUND_REDEEM_VISIT') DO NOTHING
          `;
        }
      }
    }

    // --- 4. REFUND REDEEMED PUNCH CARD REWARD ---
    if (redeemVisitTx && !hasVisitRedeemRefund && !lockedVisitRedeemRefunded) {
      rewardsUnlocked = rewardsUnlocked + 1;
      balanceChanged = true;

      await sql`
        INSERT INTO loyalty_transactions (
          restaurant_id, customer_loyalty_id, user_id, order_id, transaction_type, points_delta, visit_delta, notes
        ) VALUES (
          ${restaurantId}, ${customerLoyaltyId}, ${userId}, ${orderId}, 'REFUND_REDEEM_VISIT', 0, 0,
          'Order cancelled - punch card reward restored'
        )
        ON CONFLICT (order_id, transaction_type) WHERE order_id IS NOT NULL AND transaction_type IN ('EARN_POINTS', 'REVERSAL_REFUND', 'REFUND_REDEEM_POINTS', 'REFUND_REDEEM_VISIT') DO NOTHING
      `;

      if (!redeemVisitTx.order_id) {
        await sql`UPDATE loyalty_transactions SET order_id = ${orderId} WHERE id = ${redeemVisitTx.id}`;
      }
    } else if (!redeemVisitTx && (order?.loyalty_reward_id === 'PUNCH_CARD_REWARD' || order?.loyalty_reward_id === 'punch_card') && !hasVisitRedeemRefund && !lockedVisitRedeemRefunded) {
      rewardsUnlocked = rewardsUnlocked + 1;
      balanceChanged = true;

      await sql`
        INSERT INTO loyalty_transactions (
          restaurant_id, customer_loyalty_id, user_id, order_id, transaction_type, points_delta, visit_delta, notes
        ) VALUES (
          ${restaurantId}, ${customerLoyaltyId}, ${userId}, ${orderId}, 'REFUND_REDEEM_VISIT', 0, 0,
          'Order cancelled - punch card reward restored'
        )
        ON CONFLICT (order_id, transaction_type) WHERE order_id IS NOT NULL AND transaction_type IN ('EARN_POINTS', 'REVERSAL_REFUND', 'REFUND_REDEEM_POINTS', 'REFUND_REDEEM_VISIT') DO NOTHING
      `;
    }

    if (balanceChanged) {
      await sql`
        UPDATE customer_loyalty
        SET points_balance = ${currentBalance},
            total_points_earned = ${totalEarned},
            total_points_redeemed = ${totalRedeemed},
            total_visits = ${totalVisits},
            visit_progress = ${visitProgress},
            rewards_unlocked = ${rewardsUnlocked},
            total_spent = ${totalSpent},
            updated_at = NOW()
        WHERE id = ${customerLoyaltyId}
      `;
    }
  } catch (err) {
    console.error('Error reversing/refunding loyalty points for cancelled order:', err);
  }
}

export async function redeemLoyaltyReward(restaurantId: string, phone: string, rewardId: string, orderId?: string) {
  try {
    const isUuid = (str?: string | null) => Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));
    const validOrderId = isUuid(orderId) ? orderId : null;

    const settings = await getLoyaltySettings(restaurantId);
    if (!settings || !settings.is_enabled) {
      throw new Error('Loyalty rewards program is currently disabled');
    }

    const cleanDigits = phone.replace(/\D/g, '');
    const last10 = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : cleanDigits;

    let customerLoyalty = null;
    if (last10) {
      const matchRows = await sql`
        SELECT cl.*, u.name, u.phone
        FROM customer_loyalty cl
        JOIN users u ON u.id = cl.user_id
        WHERE cl.restaurant_id = ${restaurantId}
          AND (
            u.phone = ${phone.trim()}
            OR u.phone = ${cleanDigits}
            OR u.phone = ${'+91' + last10}
            OR RIGHT(REGEXP_REPLACE(u.phone, '\\D', '', 'g'), 10) = ${last10}
          )
        ORDER BY cl.points_balance DESC, cl.updated_at DESC
        LIMIT 1
      `;
      if (matchRows.length > 0) {
        customerLoyalty = matchRows[0];
      }
    }

    if (!customerLoyalty) {
      customerLoyalty = await getOrCreateCustomerLoyaltyByPhone(restaurantId, phone);
    }

    if (!customerLoyalty) {
      throw new Error('Customer profile not found');
    }

    // Handle PUNCH_CARD milestone reward redemption (only for punch card specific reward ID)
    const isPunchCardReward = rewardId === 'PUNCH_CARD_REWARD' || rewardId === 'punch_card';
    if (isPunchCardReward) {
      const milestoneTarget = Number(settings.visit_milestone_count || 1);
      const visits = Number(customerLoyalty.total_visits || 0);
      const unlocked = Number(customerLoyalty.rewards_unlocked || 0);

      if (visits < milestoneTarget && unlocked <= 0) {
        throw new Error(`Milestone visits not reached (${visits}/${milestoneTarget} visits recorded)`);
      }

      const newUnlocked = Math.max(0, unlocked > 0 ? unlocked - 1 : 0);
      await sql`
        UPDATE customer_loyalty
        SET rewards_unlocked = ${newUnlocked},
            updated_at = NOW()
        WHERE id = ${customerLoyalty.id} AND restaurant_id = ${restaurantId}
      `;

      const rewardName = settings.punch_card_reward_type === 'FREE_ITEM'
        ? `Free ${settings.punch_card_product_name || 'Gift Item'}`
        : `${settings.punch_card_reward_value || 100} Bonus Points`;

      await sql`
        INSERT INTO loyalty_transactions (restaurant_id, customer_loyalty_id, user_id, order_id, transaction_type, points_delta, visit_delta, notes)
        VALUES (${restaurantId}, ${customerLoyalty.id}, ${customerLoyalty.user_id}, ${validOrderId}, 'REDEEM_VISIT', 0, 0, ${`Redeemed punch card reward: ${rewardName}`})
      `;

      if (validOrderId) {
        await sql`
          UPDATE orders
          SET loyalty_reward_id = COALESCE(loyalty_reward_id, 'PUNCH_CARD_REWARD')
          WHERE id = ${validOrderId} AND restaurant_id = ${restaurantId}
        `;
      }

      return {
        success: true,
        reward: {
          id: 'PUNCH_CARD_REWARD',
          name: rewardName,
          reward_type: settings.punch_card_reward_type,
          discount_value: Number(settings.punch_card_product_price || settings.punch_card_reward_value || 0),
          product_id: settings.punch_card_product_id,
        },
        customer: {
          id: customerLoyalty.id,
          name: customerLoyalty.name,
          phone: customerLoyalty.phone,
          rewards_unlocked: newUnlocked,
        }
      };
    }

    const rewardRes = await sql`
      SELECT * FROM loyalty_rewards WHERE id = ${rewardId} AND restaurant_id = ${restaurantId} AND is_active = true LIMIT 1
    `;
    if (rewardRes.length === 0) {
      throw new Error('Reward not found or inactive');
    }
    const reward = rewardRes[0];

    const currentPoints = Number(customerLoyalty.points_balance || 0);
    const requiredPoints = Number(reward.points_required || 0);

    if (currentPoints < requiredPoints) {
      throw new Error(`Insufficient points balance (${currentPoints} pts available, ${requiredPoints} pts required)`);
    }

    const newPointsBalance = currentPoints - requiredPoints;
    const newTotalRedeemed = Number(customerLoyalty.total_points_redeemed || 0) + requiredPoints;

    await sql`
      UPDATE customer_loyalty
      SET points_balance = ${newPointsBalance},
          total_points_redeemed = ${newTotalRedeemed},
          updated_at = NOW()
      WHERE id = ${customerLoyalty.id} AND restaurant_id = ${restaurantId}
    `;

    await sql`
      INSERT INTO loyalty_transactions (restaurant_id, customer_loyalty_id, user_id, order_id, reward_id, transaction_type, points_delta, visit_delta, notes)
      VALUES (${restaurantId}, ${customerLoyalty.id}, ${customerLoyalty.user_id}, ${validOrderId}, ${reward.id}, 'REDEEM_POINTS', ${-requiredPoints}, 0, ${`Redeemed reward: ${reward.name}`})
    `;

    if (validOrderId) {
      await sql`
        UPDATE orders
        SET loyalty_reward_id = COALESCE(loyalty_reward_id, ${reward.id})
        WHERE id = ${validOrderId} AND restaurant_id = ${restaurantId}
      `;
    }

    return {
      success: true,
      reward,
      new_points_balance: newPointsBalance,
      customer: {
        id: customerLoyalty.id,
        name: customerLoyalty.name,
        phone: customerLoyalty.phone,
        points_balance: newPointsBalance,
      }
    };
  } catch (err: any) {
    throw err;
  }
}


