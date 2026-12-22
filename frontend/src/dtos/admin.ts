export type Order = {
  id: string;
  table: number;
  minutes?: number;
  readyAt?: string | null;
  customer: string;
  phone: string;
  items: string;
  total: number;
  status: string;
  day: string;
  time: string;
  orderItems: { name: string; quantity: number; customizations: string[] }[];
};

export type Customer = {
  name: string;
  phone: string;
  orders: number;
  spent: number;
  favorite: string;
};
