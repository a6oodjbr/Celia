export type DiningTable = { table_number: number; token: string };

export type BackendMenuItem = {
  name_ar?: string;
  description_ar?: string;
  available?: boolean;
  id?: string;
  slug?: string;
  name?: string;
  category?: string;
  description?: string;
  price?: number | string;
  calories?: number | string;
  image?: string;
  ingredients?: unknown;
  tags?: unknown;
  customizations?: unknown;
  popular?: boolean;
  price_estimation_method?: string;
  calories_estimation_method?: string;
  updated_at?: string;
};

export type CustomerProfile = { token: string; id: string; name: string; phone: string };

export type MenuItemPayload = Omit<BackendMenuItem, "id" | "slug"> & { name: string; category: string };

export type CustomerOrderItem = { id?: number; name: string; quantity: number; customizations: string[] };

export type CustomerOrder = { auto_ready_at?: string | null; estimated_minutes?: number; table_number?: number; id: string; user_id: string; status: string; submitted_at: string; order_items: CustomerOrderItem[] };

export type AdminAnalytics = {
  period: string;
  total_orders: number;
  revenue: number;
  status_counts: Record<string, number>;
  series: { label: string; value: number }[];
};

export type ChatRequest = { user_id: string; session_id: string; message: string };
export type ChatResponse = {
  answer: string;
  recommendations: BackendMenuItem[];
  order_status: string;
  order_items: (CustomerOrderItem & { menu_item_id?: string })[];
  order_id?: string | null;
};

export type CustomerDetails = { name: string; phone: string; birth_date: string };
export type CustomerCredentials = { phone: string; birth_date: string };
export type MenuEvent = { action?: string; item?: BackendMenuItem };
export type OpenTableResponse = { table_number: number };
export type LoginResponse = { token: string };
export type SubmitResponse = { order_id?: string };
