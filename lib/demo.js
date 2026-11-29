// Made-up sample data for previewing the UI without reaching heb.com.
// Only used when the server runs with DEMO=1; the UI shows a "Demo data" banner.

const STORES = [
  { id: '9001', name: 'Demo Market Downtown', address: '100 Congress Ave', city: 'Austin', state: 'TX', zip: '78701' },
  { id: '9002', name: 'Demo Market Northside', address: '2400 Oak Blvd', city: 'San Antonio', state: 'TX', zip: '78216' },
  { id: '9003', name: 'Demo Market Heights', address: '815 Yale St', city: 'Houston', state: 'TX', zip: '77008' },
  { id: '9004', name: 'Demo Market Riverside', address: '37 Mill Rd', city: 'New Braunfels', state: 'TX', zip: '78130' },
];

const ITEMS = [
  ['Smoked Jalapeño Pimento Cheese', 'Hill Country Creamery', 'Deli', 5.98, '12 oz', '🧀'],
  ['Mango Habanero Salsa', 'Rio Verde', 'Pantry', 3.48, '16 oz', '🥭'],
  ['Brown Butter Pecan Cold Brew', 'Lone Star Roasters', 'Beverages', 4.98, '32 fl oz', '☕'],
  ['Hatch Green Chile Tortillas', 'La Abuela', 'Bakery', 2.97, '10 ct', '🌶️'],
  ['Honeycrisp Apple Chips', 'Orchard Lane', 'Snacks', 3.98, '3.5 oz', '🍎'],
  ['Birria Street Taco Kit', 'Cocina Fácil', 'Meal Kits', 11.98, '1.4 lb', '🌮'],
  ['Watermelon Mint Sparkling Water', 'Bubbl', 'Beverages', 4.68, '8 pk', '🍉'],
  ['Sea Salt Dark Chocolate Bark', 'Cacao & Co', 'Candy', 4.48, '5 oz', '🍫'],
  ['Texas Peach Greek Yogurt', 'Pasture Pride', 'Dairy', 1.28, '5.3 oz', '🍑'],
  ['Everything Bagel Sourdough', 'Rise Bakehouse', 'Bakery', 4.98, '24 oz', '🥯'],
  ['Spicy Pickle Kettle Chips', 'Crunch Ranch', 'Snacks', 3.68, '8 oz', '🥒'],
  ['Oat Milk Horchata', 'Planta', 'Dairy Alternatives', 4.28, '48 fl oz', '🥛'],
  ['Chimichurri Marinated Chicken Thighs', 'Ranch Table', 'Meat', 9.47, '1.5 lb', '🍗'],
  ['Strawberry Basil Gelato', 'Dolce Vita', 'Frozen', 5.98, '1 pt', '🍓'],
  ['Elote Seasoning Blend', 'Spice Trail', 'Pantry', 2.98, '2.6 oz', '🌽'],
  ['Cauliflower Crust Margherita Pizza', 'Good Crust', 'Frozen', 7.98, '11 oz', '🍕'],
  ['Prickly Pear Kombucha', 'Desert Bloom', 'Beverages', 3.48, '16 fl oz', '🌵'],
  ['Brisket Burnt Ends', 'Pit Boss Provisions', 'Meat', 14.98, '1 lb', '🔥'],
  ['Lavender Honey Granola', 'Meadow Mill', 'Breakfast', 5.48, '12 oz', '🍯'],
  ['Tamarind Chili Gummies', 'Dulce Loco', 'Candy', 2.48, '5 oz', '🍬'],
  ['Roasted Poblano Hummus', 'Mezze Lab', 'Deli', 4.28, '10 oz', '🫑'],
  ['Cinnamon Churro Protein Bars', 'Fuel Up', 'Snacks', 6.98, '5 ct', '💪'],
  ['Key Lime Pie Bites', 'Sweet Spot', 'Bakery', 5.98, '12 ct', '🥧'],
  ['Cold-Pressed Ginger Shots', 'Root & Rind', 'Beverages', 7.98, '6 pk', '🫚'],
];

export function demoStores(query) {
  const q = query.toLowerCase();
  const hits = STORES.filter((s) => `${s.name} ${s.city} ${s.zip}`.toLowerCase().includes(q));
  return (hits.length ? hits : STORES).map((s, i) => ({ ...s, distance: Math.round((1.2 + i * 3.7) * 10) / 10 }));
}

export function demoProducts(storeId) {
  const store = STORES.find((s) => s.id === String(storeId));
  const seed = [...String(storeId)].reduce((a, c) => a + c.charCodeAt(0), 0);
  const products = ITEMS.map(([name, brand, category, price, size, emoji], i) => {
    const onSale = (i + seed) % 5 === 0;
    const now = onSale ? Math.round(price * 0.8 * 100) / 100 : price;
    return {
      id: `demo-${i}`,
      name,
      brand,
      image: null,
      emoji,
      url: '#',
      size,
      category,
      price: now,
      priceText: `$${now.toFixed(2)}`,
      wasPrice: onSale ? price : null,
      onSale,
      unitText: '',
      inStock: (i + seed) % 9 !== 0,
    };
  });
  return {
    storeId: String(storeId),
    storeName: store?.name ?? `Demo store #${storeId}`,
    products,
    fetchedAt: new Date().toISOString(),
  };
}
