// Hand-written to match supabase/migrations/20261203000000_initial_schema.sql.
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
export type ProductUnit = 'kg' | 'g' | 'pcs' | 'l' | 'ml'
export type StockMovementType = 'purchase' | 'adjustment' | 'waste' | 'sale'
export type SaleChannel = 'dine_in' | 'takeaway' | 'delivery'
export type WasteReason = 'spoiled' | 'expired' | 'overproduction' | 'other'
export type PredictionType = 'sales_forecast' | 'waste_forecast'

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          display_name: string
          role: UserRole
          created_at: string
          updated_at: string
        }
        Insert: {
          id: string
          display_name?: string
          role?: UserRole
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          display_name?: string
          role?: UserRole
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          id: string
          name: string
          color: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          color?: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          color?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      products: {
        // Contract (Person 3) columns. The team migration currently uses a
        // different shape (category_id, cost_price, sell_price, ...) — the two
        // sets are unioned here until the schema is aligned in the shared DB.
        Row: {
          id: string
          name: string
          category: string | null
          selling_price: number
          unit_cost: number
          is_active: boolean
          created_at: string
          category_id?: string | null
          unit?: ProductUnit
          cost_price?: number
          sell_price?: number
          current_stock?: number
          low_stock_threshold?: number
          expiry_date?: string | null
          updated_at?: string
        }
        Insert: {
          id?: string
          name: string
          category?: string | null
          selling_price?: number
          unit_cost?: number
          is_active?: boolean
          created_at?: string
          category_id?: string | null
          unit?: ProductUnit
          cost_price?: number
          sell_price?: number
          current_stock?: number
          low_stock_threshold?: number
          expiry_date?: string | null
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          category?: string | null
          selling_price?: number
          unit_cost?: number
          is_active?: boolean
          created_at?: string
          category_id?: string | null
          unit?: ProductUnit
          cost_price?: number
          sell_price?: number
          current_stock?: number
          low_stock_threshold?: number
          expiry_date?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'products_category_id_fkey'
            columns: ['category_id']
            isOneToOne: false
            referencedRelation: 'categories'
            referencedColumns: ['id']
          },
        ]
      }
      stock_movements: {
        Row: {
          id: string
          product_id: string
          movement_type: StockMovementType
          quantity: number
          unit_cost: number | null
          note: string | null
          performed_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          product_id: string
          movement_type: StockMovementType
          quantity: number
          unit_cost?: number | null
          note?: string | null
          performed_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          product_id?: string
          movement_type?: StockMovementType
          quantity?: number
          unit_cost?: number | null
          note?: string | null
          performed_by?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'stock_movements_product_id_fkey'
            columns: ['product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'stock_movements_performed_by_fkey'
            columns: ['performed_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      sales: {
        Row: {
          id: string
          sold_at: string
          total_amount: number
          channel: SaleChannel
          served_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          sold_at?: string
          total_amount?: number
          channel?: SaleChannel
          served_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          sold_at?: string
          total_amount?: number
          channel?: SaleChannel
          served_by?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'sales_served_by_fkey'
            columns: ['served_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      sale_items: {
        Row: {
          id: string
          sale_id: string
          product_id: string
          quantity: number
          unit_price: number
          line_total: number
          created_at: string
        }
        Insert: {
          id?: string
          sale_id: string
          product_id: string
          quantity: number
          unit_price: number
          line_total: number
          created_at?: string
        }
        Update: {
          id?: string
          sale_id?: string
          product_id?: string
          quantity?: number
          unit_price?: number
          line_total?: number
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'sale_items_sale_id_fkey'
            columns: ['sale_id']
            isOneToOne: false
            referencedRelation: 'sales'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'sale_items_product_id_fkey'
            columns: ['product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['id']
          },
        ]
      }
      waste_records: {
        Row: {
          id: string
          product_id: string
          quantity: number
          reason: WasteReason
          cost_impact: number
          note: string | null
          recorded_by: string | null
          wasted_at: string
          created_at: string
        }
        Insert: {
          id?: string
          product_id: string
          quantity: number
          reason?: WasteReason
          cost_impact?: number
          note?: string | null
          recorded_by?: string | null
          wasted_at?: string
          created_at?: string
        }
        Update: {
          id?: string
          product_id?: string
          quantity?: number
          reason?: WasteReason
          cost_impact?: number
          note?: string | null
          recorded_by?: string | null
          wasted_at?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'waste_records_product_id_fkey'
            columns: ['product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'waste_records_recorded_by_fkey'
            columns: ['recorded_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      ai_predictions: {
        Row: {
          id: string
          prediction_type: PredictionType
          target_date: string
          product_id: string | null
          payload: Json
          created_at: string
        }
        Insert: {
          id?: string
          prediction_type: PredictionType
          target_date: string
          product_id?: string | null
          payload?: Json
          created_at?: string
        }
        Update: {
          id?: string
          prediction_type?: PredictionType
          target_date?: string
          product_id?: string | null
          payload?: Json
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'ai_predictions_product_id_fkey'
            columns: ['product_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['id']
          },
        ]
      }
      // ==== Person 3 contract tables ====
      regions: {
        Row: {
          id: string
          name: string
          state: string
          population: number | null
          avg_income_level: string | null
          lat: number | null
          lng: number | null
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          state: string
          population?: number | null
          avg_income_level?: string | null
          lat?: number | null
          lng?: number | null
          created_at?: string
        }
        Update: {
          [key: string]: string | number | null | undefined
        }
        Relationships: []
      }
      branches: {
        Row: {
          id: string
          name: string
          region_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          region_id?: string | null
          created_at?: string
        }
        Update: {
          [key: string]: string | null | undefined
        }
        Relationships: [
          {
            foreignKeyName: 'branches_region_id_fkey'
            columns: ['region_id']
            isOneToOne: false
            referencedRelation: 'regions'
            referencedColumns: ['id']
          },
        ]
      }
      suppliers: {
        Row: {
          id: string
          name: string
          email: string | null
          phone: string | null
          payment_terms_days: number
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          email?: string | null
          phone?: string | null
          payment_terms_days?: number
          created_at?: string
        }
        Update: {
          [key: string]: string | number | null | undefined
        }
        Relationships: []
      }
      ingredients: {
        Row: {
          id: string
          name: string
          unit: string
          supplier_id: string | null
          cost_per_unit: number
          expiry_date: string | null
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          unit: string
          supplier_id?: string | null
          cost_per_unit?: number
          expiry_date?: string | null
          created_at?: string
        }
        Update: {
          [key: string]: string | number | null | undefined
        }
        Relationships: [
          {
            foreignKeyName: 'ingredients_supplier_id_fkey'
            columns: ['supplier_id']
            isOneToOne: false
            referencedRelation: 'suppliers'
            referencedColumns: ['id']
          },
        ]
      }
      product_ingredients: {
        Row: {
          product_id: string
          ingredient_id: string
          qty_per_unit: number
          created_at: string
        }
        Insert: {
          product_id: string
          ingredient_id: string
          qty_per_unit?: number
          created_at?: string
        }
        Update: {
          [key: string]: string | number | undefined
        }
        Relationships: [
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
      }
      inventory: {
        Row: {
          id: string
          ingredient_id: string
          branch_id: string
          quantity: number
          reorder_level: number
          updated_at: string
        }
        Insert: {
          id?: string
          ingredient_id: string
          branch_id: string
          quantity?: number
          reorder_level?: number
          updated_at?: string
        }
        Update: {
          [key: string]: string | number | undefined
        }
        Relationships: [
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
      }
      food_waste_records: {
        Row: {
          id: string
          branch_id: string
          product_id: string | null
          ingredient_id: string | null
          waste_date: string
          quantity: number
          unit: string
          estimated_cost: number
          reason: string
          data_source: string
          created_at: string
        }
        Insert: {
          id?: string
          branch_id: string
          product_id?: string | null
          ingredient_id?: string | null
          waste_date?: string
          quantity: number
          unit: string
          estimated_cost?: number
          reason?: string
          data_source?: string
          created_at?: string
        }
        Update: {
          [key: string]: string | number | null | undefined
        }
        Relationships: [
          {
            foreignKeyName: 'food_waste_records_branch_id_fkey'
            columns: ['branch_id']
            isOneToOne: false
            referencedRelation: 'branches'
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
            foreignKeyName: 'food_waste_records_ingredient_id_fkey'
            columns: ['ingredient_id']
            isOneToOne: false
            referencedRelation: 'ingredients'
            referencedColumns: ['id']
          },
        ]
      }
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
      product_unit: ProductUnit
      stock_movement_type: StockMovementType
      sale_channel: SaleChannel
      waste_reason: WasteReason
      prediction_type: PredictionType
    }
    CompositeTypes: Record<string, never>
  }
}
