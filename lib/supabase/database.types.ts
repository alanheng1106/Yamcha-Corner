// Matches supabase/migrations/20261203000000_initial_schema.sql
// (contract-compliant version) plus Person 3's RPCs from sql/02_functions.sql
// and the expenses module (supabase/migrations/20261204000000_expenses_recurring.sql;
// expenses itself comes from services/data-gen/migrations/00_missing_tables.sql).
// Can be regenerated with the Supabase CLI later:
//   supabase gen types typescript --project-id <ref> > lib/supabase/database.types.ts

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type UserRole = 'owner' | 'staff' | 'judge'
export type DataSource = 'real' | 'simulated'
export type WasteReason =
  | 'overproduction'
  | 'expired'
  | 'spoiled'
  | 'preparation'
  | 'other'
export type MovementType =
  | 'stock_in'
  | 'stock_out'
  | 'adjustment'
  | 'waste'
  | 'sale'
export type ExpenseCategory =
  | 'rent'
  | 'salary'
  | 'utilities'
  | 'ingredients'
  | 'marketing'
  | 'other'
export type ChatRole = 'user' | 'assistant'
export type PurchaseStatus =
  | 'draft'
  | 'approved'
  | 'sent'
  | 'delivered'
  | 'rejected'
  | 'cancelled'
export type UrgencyLevel = 'critical' | 'soon' | 'normal'

type TableSchema<Row, Insert, Update, Relationships> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: Relationships
}

type Permission = {
  foreignKeyName: string
  columns: string[]
  isOneToOne: boolean
  referencedRelation: string
  referencedColumns: string[]
}

export interface Database {
  public: {
    Tables: {
      profiles: TableSchema<
        {
          id: string
          display_name: string
          role: UserRole
          created_at: string
          updated_at: string
        },
        {
          id: string
          display_name?: string
          role?: UserRole
          created_at?: string
          updated_at?: string
        },
        {
          id?: string
          display_name?: string
          role?: UserRole
          created_at?: string
          updated_at?: string
        },
        []
      >
      regions: TableSchema<
        {
          id: string
          name: string
          state: string
          population: number | null
          avg_income_level: string | null
          lat: number | null
          lng: number | null
          created_at: string
        },
        {
          id?: string
          name: string
          state: string
          population?: number | null
          avg_income_level?: string | null
          lat?: number | null
          lng?: number | null
          created_at?: string
        },
        {
          id?: string
          name?: string
          state?: string
          population?: number | null
          avg_income_level?: string | null
          lat?: number | null
          lng?: number | null
          created_at?: string
        },
        []
      >
      branches: TableSchema<
        {
          id: string
          name: string
          region_id: string | null
          created_at: string
        },
        {
          id?: string
          name: string
          region_id?: string | null
          created_at?: string
        },
        {
          id?: string
          name?: string
          region_id?: string | null
          created_at?: string
        },
        Permission[]
      >
      suppliers: TableSchema<
        {
          id: string
          name: string
          email: string | null
          phone: string | null
          payment_terms_days: number
          created_at: string
        },
        {
          id?: string
          name: string
          email?: string | null
          phone?: string | null
          payment_terms_days?: number
          created_at?: string
        },
        {
          id?: string
          name?: string
          email?: string | null
          phone?: string | null
          payment_terms_days?: number
          created_at?: string
        },
        []
      >
      products: TableSchema<
        {
          id: string
          name: string
          category: string | null
          selling_price: number
          unit_cost: number
          is_active: boolean
          created_at: string
        },
        {
          id?: string
          name: string
          category?: string | null
          selling_price?: number
          unit_cost?: number
          is_active?: boolean
          created_at?: string
        },
        {
          id?: string
          name?: string
          category?: string | null
          selling_price?: number
          unit_cost?: number
          is_active?: boolean
          created_at?: string
        },
        []
      >
      ingredients: TableSchema<
        {
          id: string
          name: string
          unit: string
          supplier_id: string | null
          cost_per_unit: number
          expiry_date: string | null
          created_at: string
        },
        {
          id?: string
          name: string
          unit: string
          supplier_id?: string | null
          cost_per_unit?: number
          expiry_date?: string | null
          created_at?: string
        },
        {
          id?: string
          name?: string
          unit?: string
          supplier_id?: string | null
          cost_per_unit?: number
          expiry_date?: string | null
          created_at?: string
        },
        Permission[]
      >
      product_ingredients: TableSchema<
        {
          product_id: string
          ingredient_id: string
          qty_per_unit: number
          created_at: string
        },
        {
          product_id: string
          ingredient_id: string
          qty_per_unit?: number
          created_at?: string
        },
        {
          product_id?: string
          ingredient_id?: string
          qty_per_unit?: number
          created_at?: string
        },
        [
          {
            foreignKeyName: 'product_ingredients_product_id_fkey'
            columns: ['product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'product_ingredients_ingredient_id_fkey'
            columns: ['ingredient_id']
            isOneToOne: false
            referencedRelation: 'ingredients'
            referencedColumns: ['id']
          },
        ]
      >
      inventory: TableSchema<
        {
          id: string
          ingredient_id: string
          branch_id: string
          quantity: number
          reorder_level: number
          updated_at: string
        },
        {
          id?: string
          ingredient_id: string
          branch_id: string
          quantity?: number
          reorder_level?: number
          updated_at?: string
        },
        {
          id?: string
          ingredient_id?: string
          branch_id?: string
          quantity?: number
          reorder_level?: number
          updated_at?: string
        },
        [
          {
            foreignKeyName: 'inventory_ingredient_id_fkey'
            columns: ['ingredient_id']
            isOneToOne: false
            referencedRelation: 'ingredients'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'inventory_branch_id_fkey'
            columns: ['branch_id']
            isOneToOne: false
            referencedRelation: 'branches'
            referencedColumns: ['id']
          },
        ]
      >
      stock_movements: TableSchema<
        {
          id: string
          ingredient_id: string
          branch_id: string
          movement_type: MovementType
          quantity: number
          balance_after: number
          unit_cost_snapshot: number
          reference_note: string | null
          created_at: string
        },
        {
          id?: string
          ingredient_id: string
          branch_id: string
          movement_type?: MovementType
          quantity?: number
          balance_after?: number
          unit_cost_snapshot?: number
          reference_note?: string | null
          created_at?: string
        },
        {
          id?: string
          ingredient_id?: string
          branch_id?: string
          movement_type?: MovementType
          quantity?: number
          balance_after?: number
          unit_cost_snapshot?: number
          reference_note?: string | null
          created_at?: string
        },
        [
          {
            foreignKeyName: 'stock_movements_ingredient_id_fkey'
            columns: ['ingredient_id']
            isOneToOne: false
            referencedRelation: 'ingredients'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'stock_movements_branch_id_fkey'
            columns: ['branch_id']
            isOneToOne: false
            referencedRelation: 'branches'
            referencedColumns: ['id']
          },
        ]
      >
      food_waste_records: TableSchema<
        {
          id: string
          branch_id: string
          product_id: string | null
          ingredient_id: string | null
          waste_date: string
          quantity: number
          unit: string
          estimated_cost: number
          reason: WasteReason
          data_source: DataSource
          created_at: string
        },
        {
          id?: string
          branch_id: string
          product_id?: string | null
          ingredient_id?: string | null
          waste_date?: string
          quantity: number
          unit: string
          estimated_cost?: number
          reason?: WasteReason
          data_source?: DataSource
          created_at?: string
        },
        {
          id?: string
          branch_id?: string
          product_id?: string | null
          ingredient_id?: string | null
          waste_date?: string
          unit?: string
          quantity?: number
          estimated_cost?: number
          reason?: WasteReason
          data_source?: DataSource
          created_at?: string
        },
        [
          {
            foreignKeyName: 'food_waste_records_ingredient_id_fkey'
            columns: ['ingredient_id']
            isOneToOne: false
            referencedRelation: 'ingredients'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'food_waste_records_product_id_fkey'
            columns: ['product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'food_waste_records_branch_id_fkey'
            columns: ['branch_id']
            isOneToOne: false
            referencedRelation: 'branches'
            referencedColumns: ['id']
          },
        ]
      >
      expenses: TableSchema<
        {
          id: string
          branch_id: string
          category: ExpenseCategory
          amount: number
          expense_date: string
          description: string | null
          data_source: DataSource
          recurring_id: string | null
          created_at: string
        },
        {
          id?: string
          branch_id: string
          category: ExpenseCategory
          amount: number
          expense_date: string
          description?: string | null
          data_source?: DataSource
          recurring_id?: string | null
          created_at?: string
        },
        {
          id?: string
          branch_id?: string
          category?: ExpenseCategory
          amount?: number
          expense_date?: string
          description?: string | null
          data_source?: DataSource
          recurring_id?: string | null
          created_at?: string
        },
        [
          {
            foreignKeyName: 'expenses_branch_id_fkey'
            columns: ['branch_id']
            isOneToOne: false
            referencedRelation: 'branches'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'expenses_recurring_id_fkey'
            columns: ['recurring_id']
            isOneToOne: false
            referencedRelation: 'recurring_expenses'
            referencedColumns: ['id']
          },
        ]
      >
      recurring_expenses: TableSchema<
        {
          id: string
          branch_id: string
          category: ExpenseCategory
          amount: number
          description: string | null
          day_of_month: number
          is_active: boolean
          last_generated_month: string | null
          created_at: string
        },
        {
          id?: string
          branch_id: string
          category: ExpenseCategory
          amount: number
          description?: string | null
          day_of_month: number
          is_active?: boolean
          last_generated_month?: string | null
          created_at?: string
        },
        {
          id?: string
          branch_id?: string
          category?: ExpenseCategory
          amount?: number
          description?: string | null
          day_of_month?: number
          is_active?: boolean
          last_generated_month?: string | null
          created_at?: string
        },
        [
          {
            foreignKeyName: 'recurring_expenses_branch_id_fkey'
            columns: ['branch_id']
            isOneToOne: false
            referencedRelation: 'branches'
            referencedColumns: ['id']
          },
        ]
      >
      sales_transactions: TableSchema<
        {
          id: string
          branch_id: string
          transaction_time: string
          payment_method: string | null
          total_amount: number
          created_by: string | null
          data_source: DataSource
          created_at: string
        },
        {
          id?: string
          branch_id: string
          transaction_time?: string
          payment_method?: string | null
          total_amount?: number
          created_by?: string | null
          data_source?: DataSource
          created_at?: string
        },
        {
          id?: string
          branch_id?: string
          transaction_time?: string
          payment_method?: string | null
          total_amount?: number
          created_by?: string | null
          data_source?: DataSource
          created_at?: string
        },
        Permission[]
      >
      sales_items: TableSchema<
        {
          id: string
          transaction_id: string
          product_id: string
          quantity: number
          unit_price: number
          unit_cost: number
          created_at: string
        },
        {
          id?: string
          transaction_id: string
          product_id: string
          quantity?: number
          unit_price?: number
          unit_cost?: number
          created_at?: string
        },
        {
          id?: string
          transaction_id?: string
          product_id?: string
          quantity?: number
          unit_price?: number
          unit_cost?: number
          created_at?: string
        },
        Permission[]
      >
      chat_conversations: TableSchema<
        {
          id: string
          user_id: string
          title: string
          created_at: string
          updated_at: string
        },
        {
          id?: string
          user_id: string
          title?: string
          created_at?: string
          updated_at?: string
        },
        {
          id?: string
          user_id?: string
          title?: string
          created_at?: string
          updated_at?: string
        },
        []
      >
      chat_messages: TableSchema<
        {
          id: string
          conversation_id: string
          role: ChatRole
          content: string
          attachments: string[]
          created_at: string
        },
        {
          id?: string
          conversation_id: string
          role: ChatRole
          content: string
          attachments?: string[]
          created_at?: string
        },
        {
          id?: string
          conversation_id?: string
          role?: ChatRole
          content?: string
          attachments?: string[]
          created_at?: string
        },
        [
          {
            foreignKeyName: 'chat_messages_conversation_id_fkey'
            columns: ['conversation_id']
            isOneToOne: false
            referencedRelation: 'chat_conversations'
            referencedColumns: ['id']
          },
        ]
      >
      purchase_orders: TableSchema<
        {
          id: string
          supplier_id: string
          branch_id: string
          status: PurchaseStatus
          total_cost: number
          message_text: string | null
          generated_reason: string | null
          created_by: string | null
          created_at: string
          approved_at: string | null
          sent_at: string | null
          delivered_at: string | null
        },
        {
          id?: string
          supplier_id: string
          branch_id: string
          status?: PurchaseStatus
          total_cost?: number
          message_text?: string | null
          generated_reason?: string | null
          created_by?: string | null
          created_at?: string
          approved_at?: string | null
          sent_at?: string | null
          delivered_at?: string | null
        },
        {
          id?: string
          supplier_id?: string
          branch_id?: string
          status?: PurchaseStatus
          total_cost?: number
          message_text?: string | null
          generated_reason?: string | null
          created_by?: string | null
          approved_at?: string | null
          sent_at?: string | null
          delivered_at?: string | null
        },
        [
          {
            foreignKeyName: 'purchase_orders_supplier_id_fkey'
            columns: ['supplier_id']
            isOneToOne: false
            referencedRelation: 'suppliers'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'purchase_orders_branch_id_fkey'
            columns: ['branch_id']
            isOneToOne: false
            referencedRelation: 'branches'
            referencedColumns: ['id']
          },
        ]
      >
      purchase_order_items: TableSchema<
        {
          id: string
          order_id: string
          ingredient_id: string
          quantity: number
          unit: string
          unit_cost: number
          urgency: UrgencyLevel
          price_increased: boolean
          reason: string
        },
        {
          id?: string
          order_id: string
          ingredient_id: string
          quantity: number
          unit?: string
          unit_cost?: number
          urgency?: UrgencyLevel
          price_increased?: boolean
          reason: string
        },
        {
          id?: string
          order_id?: string
          ingredient_id?: string
          quantity?: number
          unit?: string
          unit_cost?: number
          urgency?: UrgencyLevel
          price_increased?: boolean
          reason?: string
        },
        [
          {
            foreignKeyName: 'purchase_order_items_order_id_fkey'
            columns: ['order_id']
            isOneToOne: false
            referencedRelation: 'purchase_orders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'purchase_order_items_ingredient_id_fkey'
            columns: ['ingredient_id']
            isOneToOne: false
            referencedRelation: 'ingredients'
            referencedColumns: ['id']
          },
        ]
      >
    }
    Views: Record<string, never>
    Functions: {
      add_stock: {
        Args: {
          p_ingredient_id: string
          p_branch_id: string
          p_quantity: number
          p_note?: string
        }
        Returns: number
      }
      remove_stock: {
        Args: {
          p_ingredient_id: string
          p_branch_id: string
          p_quantity: number
          p_note?: string
        }
        Returns: number
      }
      receive_purchase_order: {
        Args: {
          p_order_id: string
        }
        Returns: number
      }
      adjust_stock: {
        Args: {
          p_ingredient_id: string
          p_branch_id: string
          p_new_quantity: number
          p_note?: string
        }
        Returns: number
      }
      record_waste: {
        Args: {
          p_ingredient_id: string
          p_branch_id: string
          p_quantity: number
          p_reason: string
          p_waste_date?: string
          p_note?: string
        }
        Returns: Record<string, unknown>
      }
      record_sale: {
        Args: {
          p_product_id: string
          p_branch_id: string
          p_quantity: number
          p_note?: string
        }
        Returns: Record<string, unknown>
      }
      generate_recurring_expenses: {
        Args: {
          p_branch_id?: string
        }
        Returns: number
      }
      create_inventory_row: {
        Args: {
          p_ingredient_id: string
          p_branch_id: string
          p_quantity?: number
          p_reorder_level?: number
        }
        Returns: string
      }
    }
    Enums: {
      user_role: UserRole
      data_source: DataSource
    }
    CompositeTypes: Record<string, never>
  }
}
