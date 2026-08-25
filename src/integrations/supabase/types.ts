export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_label: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: string
          metadata: Json
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: string
          metadata?: Json
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
          metadata?: Json
        }
        Relationships: []
      }
      booking_idempotency: {
        Row: {
          booking_id: string | null
          created_at: string
          key: string
        }
        Insert: {
          booking_id?: string | null
          created_at?: string
          key: string
        }
        Update: {
          booking_id?: string | null
          created_at?: string
          key?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_idempotency_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_rooms: {
        Row: {
          blocks_inventory: boolean
          booking_id: string
          check_in: string
          check_out: string
          created_at: string
          currency: string
          id: string
          number_of_nights: number
          price_per_night: number
          room_id: string
          stay: unknown
          subtotal: number
        }
        Insert: {
          blocks_inventory?: boolean
          booking_id: string
          check_in: string
          check_out: string
          created_at?: string
          currency?: string
          id?: string
          number_of_nights: number
          price_per_night: number
          room_id: string
          stay?: unknown
          subtotal: number
        }
        Update: {
          blocks_inventory?: boolean
          booking_id?: string
          check_in?: string
          check_out?: string
          created_at?: string
          currency?: string
          id?: string
          number_of_nights?: number
          price_per_night?: number
          room_id?: string
          stay?: unknown
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "booking_rooms_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_rooms_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          booking_reference: string
          cancellation_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          check_in: string
          check_out: string
          created_at: string
          created_by: string | null
          currency: string
          discount_amount: number
          external_event_id: string | null
          guest_id: string
          id: string
          is_demo: boolean
          last_synced_at: string | null
          notes: string | null
          number_of_adults: number
          number_of_children: number
          number_of_guests: number
          payment_status: Database["public"]["Enums"]["payment_status"]
          property_id: string
          source: Database["public"]["Enums"]["booking_source"]
          special_requests: string | null
          status: Database["public"]["Enums"]["booking_status"]
          subtotal: number
          sync_status: Database["public"]["Enums"]["sync_status"]
          tax_amount: number
          total_amount: number
          updated_at: string
        }
        Insert: {
          booking_reference: string
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          check_in: string
          check_out: string
          created_at?: string
          created_by?: string | null
          currency?: string
          discount_amount?: number
          external_event_id?: string | null
          guest_id: string
          id?: string
          is_demo?: boolean
          last_synced_at?: string | null
          notes?: string | null
          number_of_adults?: number
          number_of_children?: number
          number_of_guests: number
          payment_status?: Database["public"]["Enums"]["payment_status"]
          property_id: string
          source?: Database["public"]["Enums"]["booking_source"]
          special_requests?: string | null
          status?: Database["public"]["Enums"]["booking_status"]
          subtotal?: number
          sync_status?: Database["public"]["Enums"]["sync_status"]
          tax_amount?: number
          total_amount?: number
          updated_at?: string
        }
        Update: {
          booking_reference?: string
          cancellation_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          check_in?: string
          check_out?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          discount_amount?: number
          external_event_id?: string | null
          guest_id?: string
          id?: string
          is_demo?: boolean
          last_synced_at?: string | null
          notes?: string | null
          number_of_adults?: number
          number_of_children?: number
          number_of_guests?: number
          payment_status?: Database["public"]["Enums"]["payment_status"]
          property_id?: string
          source?: Database["public"]["Enums"]["booking_source"]
          special_requests?: string | null
          status?: Database["public"]["Enums"]["booking_status"]
          subtotal?: number
          sync_status?: Database["public"]["Enums"]["sync_status"]
          tax_amount?: number
          total_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_guest_id_fkey"
            columns: ["guest_id"]
            isOneToOne: false
            referencedRelation: "guests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      guests: {
        Row: {
          country: string | null
          created_at: string
          email: string | null
          first_name: string
          id: string
          identification_number: string | null
          identification_type: string | null
          is_demo: boolean
          last_name: string
          notes: string | null
          phone: string | null
          updated_at: string
        }
        Insert: {
          country?: string | null
          created_at?: string
          email?: string | null
          first_name: string
          id?: string
          identification_number?: string | null
          identification_type?: string | null
          is_demo?: boolean
          last_name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          country?: string | null
          created_at?: string
          email?: string | null
          first_name?: string
          id?: string
          identification_number?: string | null
          identification_type?: string | null
          is_demo?: boolean
          last_name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount: number
          booking_id: string
          created_at: string
          currency: string
          id: string
          is_demo: boolean
          metadata: Json
          paid_at: string | null
          payment_method: string | null
          provider: string
          provider_reference: string | null
          recorded_by: string | null
          status: Database["public"]["Enums"]["payment_status"]
          updated_at: string
        }
        Insert: {
          amount: number
          booking_id: string
          created_at?: string
          currency?: string
          id?: string
          is_demo?: boolean
          metadata?: Json
          paid_at?: string | null
          payment_method?: string | null
          provider?: string
          provider_reference?: string | null
          recorded_by?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Update: {
          amount?: number
          booking_id?: string
          created_at?: string
          currency?: string
          id?: string
          is_demo?: boolean
          metadata?: Json
          paid_at?: string | null
          payment_method?: string | null
          provider?: string
          provider_reference?: string | null
          recorded_by?: string | null
          status?: Database["public"]["Enums"]["payment_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active: boolean
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          last_active_at: string | null
          phone: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          last_active_at?: string | null
          phone?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          last_active_at?: string | null
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      properties: {
        Row: {
          active: boolean
          address: string | null
          booking_policy: string | null
          cancellation_policy: string | null
          check_in_time: string
          check_out_time: string
          created_at: string
          currency: string
          email: string | null
          id: string
          name: string
          phone: string | null
          slug: string
          tax_percent: number
          timezone: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          address?: string | null
          booking_policy?: string | null
          cancellation_policy?: string | null
          check_in_time?: string
          check_out_time?: string
          created_at?: string
          currency?: string
          email?: string | null
          id?: string
          name: string
          phone?: string | null
          slug: string
          tax_percent?: number
          timezone?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string | null
          booking_policy?: string | null
          cancellation_policy?: string | null
          check_in_time?: string
          check_out_time?: string
          created_at?: string
          currency?: string
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
          slug?: string
          tax_percent?: number
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      room_blocks: {
        Row: {
          created_at: string
          created_by: string | null
          end_date: string
          id: string
          is_demo: boolean
          notes: string | null
          reason: Database["public"]["Enums"]["block_reason"]
          room_id: string
          span: unknown
          start_date: string
          status: Database["public"]["Enums"]["block_status"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          end_date: string
          id?: string
          is_demo?: boolean
          notes?: string | null
          reason?: Database["public"]["Enums"]["block_reason"]
          room_id: string
          span?: unknown
          start_date: string
          status?: Database["public"]["Enums"]["block_status"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          end_date?: string
          id?: string
          is_demo?: boolean
          notes?: string | null
          reason?: Database["public"]["Enums"]["block_reason"]
          room_id?: string
          span?: unknown
          start_date?: string
          status?: Database["public"]["Enums"]["block_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_blocks_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      room_type_rates: {
        Row: {
          created_at: string
          currency: string
          id: string
          meal_plan: Database["public"]["Enums"]["meal_plan"]
          occupancy: number
          price: number
          room_type_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          currency?: string
          id?: string
          meal_plan: Database["public"]["Enums"]["meal_plan"]
          occupancy: number
          price: number
          room_type_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          id?: string
          meal_plan?: Database["public"]["Enums"]["meal_plan"]
          occupancy?: number
          price?: number
          room_type_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_type_rates_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      room_types: {
        Row: {
          active: boolean
          amenities: string[]
          base_price: number
          bed_configuration: string | null
          capacity: number
          created_at: string
          currency: string
          description: string | null
          id: string
          image_url: string | null
          name: string
          property_id: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          amenities?: string[]
          base_price: number
          bed_configuration?: string | null
          capacity: number
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          image_url?: string | null
          name: string
          property_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          amenities?: string[]
          base_price?: number
          bed_configuration?: string | null
          capacity?: number
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          image_url?: string | null
          name?: string
          property_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "room_types_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
        ]
      }
      rooms: {
        Row: {
          active: boolean
          capacity_override: number | null
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          price_override: number | null
          property_id: string
          room_name: string | null
          room_number: string
          room_type_id: string
          status: Database["public"]["Enums"]["room_status"]
          updated_at: string
        }
        Insert: {
          active?: boolean
          capacity_override?: number | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          price_override?: number | null
          property_id: string
          room_name?: string | null
          room_number: string
          room_type_id: string
          status?: Database["public"]["Enums"]["room_status"]
          updated_at?: string
        }
        Update: {
          active?: boolean
          capacity_override?: number | null
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          price_override?: number | null
          property_id?: string
          room_name?: string | null
          room_number?: string
          room_type_id?: string
          status?: Database["public"]["Enums"]["room_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rooms_property_id_fkey"
            columns: ["property_id"]
            isOneToOne: false
            referencedRelation: "properties"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rooms_room_type_id_fkey"
            columns: ["room_type_id"]
            isOneToOne: false
            referencedRelation: "room_types"
            referencedColumns: ["id"]
          },
        ]
      }
      settings: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value?: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      block_room: {
        Args: {
          p_end: string
          p_notes?: string
          p_reason?: Database["public"]["Enums"]["block_reason"]
          p_room_id: string
          p_start: string
        }
        Returns: Json
      }
      can_manage: { Args: { _user_id: string }; Returns: boolean }
      claim_initial_admin: { Args: never; Returns: Json }
      create_booking: { Args: { payload: Json }; Returns: Json }
      dashboard_summary: { Args: { p_date?: string }; Returns: Json }
      grant_staff_role: {
        Args: {
          p_email: string
          p_role: Database["public"]["Enums"]["app_role"]
        }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
      log_audit: {
        Args: {
          _action: string
          _entity_id: string
          _entity_type: string
          _metadata?: Json
        }
        Returns: undefined
      }
      my_access: { Args: never; Returns: Json }
      reassign_booking_room: {
        Args: { p_booking_room_id: string; p_new_room_id: string }
        Returns: Json
      }
      record_payment: {
        Args: {
          p_amount: number
          p_booking_id: string
          p_method?: string
          p_provider?: string
          p_reference?: string
        }
        Returns: Json
      }
      require_staff: { Args: { _min?: string }; Returns: undefined }
      room_rate: {
        Args: {
          p_meal: Database["public"]["Enums"]["meal_plan"]
          p_occupancy: number
          p_room_type: string
        }
        Returns: number
      }
      search_availability: {
        Args: {
          p_check_in: string
          p_check_out: string
          p_guests?: number
          p_meal_plan?: string
        }
        Returns: {
          amenities: string[]
          bed_configuration: string
          capacity: number
          currency: string
          description: string
          image_url: string
          is_available: boolean
          nights: number
          price_per_night: number
          room_id: string
          room_name: string
          room_number: string
          room_type: string
          room_type_id: string
          total_price: number
          unavailable_reason: string
        }[]
      }
      set_booking_status: {
        Args: {
          p_booking_id: string
          p_reason?: string
          p_status: Database["public"]["Enums"]["booking_status"]
        }
        Returns: Json
      }
      unblock_room: { Args: { p_block_id: string }; Returns: Json }
      update_booking_stay: {
        Args: { p_booking_id: string; p_check_in: string; p_check_out: string }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "manager" | "front_desk" | "read_only"
      block_reason:
        | "maintenance"
        | "private_use"
        | "renovation"
        | "management_block"
        | "other"
      block_status: "active" | "released"
      booking_source:
        | "website"
        | "walk_in"
        | "phone"
        | "whatsapp"
        | "email"
        | "travel_agent"
        | "booking_platform"
        | "admin"
        | "other"
      booking_status:
        | "pending"
        | "confirmed"
        | "checked_in"
        | "checked_out"
        | "cancelled"
        | "no_show"
        | "expired"
      meal_plan: "bed_only" | "bed_breakfast"
      payment_status:
        | "pending"
        | "paid"
        | "failed"
        | "cancelled"
        | "refunded"
        | "partially_refunded"
      room_status: "available" | "occupied" | "blocked" | "inactive"
      sync_status: "not_synced" | "pending" | "synced" | "failed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "manager", "front_desk", "read_only"],
      block_reason: [
        "maintenance",
        "private_use",
        "renovation",
        "management_block",
        "other",
      ],
      block_status: ["active", "released"],
      booking_source: [
        "website",
        "walk_in",
        "phone",
        "whatsapp",
        "email",
        "travel_agent",
        "booking_platform",
        "admin",
        "other",
      ],
      booking_status: [
        "pending",
        "confirmed",
        "checked_in",
        "checked_out",
        "cancelled",
        "no_show",
        "expired",
      ],
      meal_plan: ["bed_only", "bed_breakfast"],
      payment_status: [
        "pending",
        "paid",
        "failed",
        "cancelled",
        "refunded",
        "partially_refunded",
      ],
      room_status: ["available", "occupied", "blocked", "inactive"],
      sync_status: ["not_synced", "pending", "synced", "failed"],
    },
  },
} as const
