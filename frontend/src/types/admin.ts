export type Order = {
  id: string;
  table: number;
  customer: string;
  phone: string;
  items: string;
  total: number;
  status: string;
  time: string;
};

export type Customer = {
  name: string;
  phone: string;
  orders: number;
  spent: number;
  favorite: string;
};
