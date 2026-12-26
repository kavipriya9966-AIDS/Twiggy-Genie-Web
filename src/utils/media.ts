export const HERO_FOOD_IMAGE = '/src/assets/images/hero_indian_thali_1798298626828.jpg';

export const FOOD_IMAGES = {
  biryani: '/src/assets/images/dish_biryani_pot_1798298628656.jpg',
  dosa: '/src/assets/images/dish_dosa_south_indian_1798298629415.jpg',
  dessert: '/src/assets/images/dish_dessert_gulab_1798298630747.jpg',
  brownie: '/src/assets/images/dish_chocolate_brownie_1798300127436.jpg',
  curry: '/src/assets/images/dish_curry_paneer_dal_1798300126020.jpg',
  chinese: '/src/assets/images/dish_chinese_noodles_1798300127525.jpg',
  seafood: '/src/assets/images/dish_seafood_prawn_1798300126688.jpg',
  street: '/src/assets/images/dish_street_chaat_1798300128089.jpg',
  healthy: '/src/assets/images/dish_healthy_bowl_1798300127131.jpg',
} as const;

export function getCuisineImage(cuisine: string): string {
  const c = cuisine.toLowerCase();
  if (c.includes('dessert') || c.includes('sweet')) return FOOD_IMAGES.dessert;
  if (c.includes('biryani')) return FOOD_IMAGES.biryani;
  if (c.includes('north')) return FOOD_IMAGES.curry;
  if (c.includes('chinese')) return FOOD_IMAGES.chinese;
  if (c.includes('seafood') || c.includes('coastal')) return FOOD_IMAGES.seafood;
  if (c.includes('street') || c.includes('chaat')) return FOOD_IMAGES.street;
  if (c.includes('healthy') || c.includes('salad')) return FOOD_IMAGES.healthy;
  if (c.includes('south')) return FOOD_IMAGES.dosa;
  return FOOD_IMAGES.curry;
}

/**
 * Matches an individual dish name (with optional cuisine fallback) to the closest
 * original generated food photograph so every menu item, cart row, and chat card
 * displays authentic imagery for that dish.
 */
export function getDishImage(dishName: string, cuisine = ''): string {
  const n = dishName.toLowerCase();
  if (/brownie|chocolate|cake|pastry|chikki|cookie|tiramisu|truffle/.test(n)) {
    return FOOD_IMAGES.brownie;
  }
  if (/gulab|jamun|rasmalai|kheer|custard|halwa|payasam|laddu|barfi|jalebi|sweet|ice cream|kulfi/.test(n)) {
    return FOOD_IMAGES.dessert;
  }
  if (/prawn|shrimp|crab|lobster|fish|coastal|pomfret|surmai/.test(n)) {
    return FOOD_IMAGES.seafood;
  }
  if (/noodle|hakka|manchurian|schezwan|fried rice|chilli paneer|chilli chicken|momo|spring roll|gobi manchurian/.test(n)) {
    return FOOD_IMAGES.chinese;
  }
  if (/salad|quinoa|sprout|khichdi|millet|grilled chicken bowl|oats|smoothie|bowl|detox/.test(n)) {
    return FOOD_IMAGES.healthy;
  }
  if (/vada pav|pani puri|dabeli|chaat|kathi roll|roll|samosa|pav bhaji|bhel|sev puri|kachori|dhokla|papdi/.test(n)) {
    return FOOD_IMAGES.street;
  }
  if (/biryani|pulao|jeera rice|lemon rice|curd rice|tamarind rice/.test(n)) {
    return FOOD_IMAGES.biryani;
  }
  if (/dosa|idli|upma|uttapam|appam|pongal|medu vada|sambar|rava|pesarattu/.test(n)) {
    return FOOD_IMAGES.dosa;
  }
  if (/paneer|dal|makhani|curry|masala|tikka|naan|roti|paratha|thali|chicken|mutton|chettinad|butter|korma|kadai|chole|rajma|kofta/.test(n)) {
    return FOOD_IMAGES.curry;
  }
  return cuisine ? getCuisineImage(cuisine) : FOOD_IMAGES.curry;
}

export function formatDietLabel(diet: string): string {
  if (diet === 'jain') return 'Jain';
  if (diet === 'eggetarian') return 'Eggetarian';
  if (diet === 'nonveg') return 'Non-Veg';
  return 'Vegetarian';
}

export function formatSpiceLabel(level: number): string {
  if (level <= 0) return 'No spice';
  if (level === 1) return 'Mild';
  if (level === 2) return 'Medium';
  if (level === 3) return 'Medium-hot';
  if (level === 4) return 'Spicy';
  return 'Extra hot';
}
