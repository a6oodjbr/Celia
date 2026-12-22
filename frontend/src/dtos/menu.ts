export type MenuOption = {
  id: string;
  name: string;
  default?: boolean;
  priceDelta?: number;
};

export type MenuCustomization = {
  id: string;
  name: string;
  required?: boolean;
  minSelections?: number;
  maxSelections?: number | null;
  options: MenuOption[];
};

export type MenuItem = {
  id: number;
  backendId?: string;
  name: string;
  nameAr: string;
  description: string;
  descriptionAr: string;
  price: number;
  category: string;
  image: string;
  tags: string[];
  calories?: number;
  ingredients?: string[];
  customizations?: MenuCustomization[];
  popular?: boolean;
  available: boolean;
  rating: number;
  time: string;
};
