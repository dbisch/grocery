// Starting stores, walking routes and usuals. Everything here is editable in the app;
// this file only matters the first time a phone opens it.

// Keyword groups, reused to guess what belongs in a zone you add yourself.
// `match` = words in a zone's name that pull the group in.
export const CATS = [
  { match: 'bakery bread', kw: 'bread, bagel, bun, roll, baguette, sourdough, croissant, muffin, tortilla bread, pita, naan, english muffin, cake, pie, donut, hamburger bun, hot dog bun, hot dog roll' },
  { match: 'deli', kw: 'deli meat, deli, ham, salami, prosciutto, lunch meat, sliced turkey, turkey breast, roast beef, pepperoni, provolone, ham and cheese, rotisserie chicken, prepared food' },
  { match: 'meat seafood fish butcher', kw: 'beef, chicken, turkey, pork, steak, bacon, sausage, ground turkey, ground beef, chicken breast, chicken thigh, lamb, meatball, hot dog, fish, salmon, shrimp, tilapia, cod, tuna steak, rib, roast' },
  { match: 'produce vegetable fruit veggie', kw: 'vegetable, veggie, fruit, banana, apple, strawberry, blueberry, raspberry, blackberry, berry, grape, orange, clementine, lemon, lime, melon, watermelon, pineapple, mango, peach, pear, plum, cherry, kiwi, avocado, salad, lettuce, spinach, kale, arugula, cabbage, broccoli, cauliflower, carrot, celery, cucumber, tomato, potato, sweet potato, onion, scallion, shallot, garlic, ginger, pepper, bell pepper, jalapeno, mushroom, zucchini, squash, corn, asparagus, green bean, brussels sprout, eggplant, beet, radish, herb, cilantro, parsley, basil, dill, mint, tofu, salad kit' },
  { match: 'dip cultured yogurt', kw: 'hummus, cream cheese, sour cream, yogurt, greek yogurt, dip, guacamole, cottage cheese, tzatziki, kefir, fresh salsa' },
  { match: 'cheese dairy', kw: 'cheese, mozzarella, mozzerella, motzerella, ricotta, cheddar, parmesan, feta, brie, swiss, gouda, goat cheese, string cheese, cheese stick, shredded cheese, sliced cheese' },
  { match: 'dairy butter refrigerated fridge', kw: 'butter, margarine, cream, heavy cream, half and half, creamer, whipped cream' },
  { match: 'milk egg dairy refrigerated fridge', kw: 'milk, egg, oat milk, almond milk, chocolate milk, buttermilk, egg white' },
  { match: 'frozen freezer', kw: 'frozen, ice cream, ice, popsicle, waffle, chicken finger, chicken nugget, chicken tender, french fry, tater tot, pizza, frozen pizza, frozen vegetable, frozen fruit, burrito, dumpling, veggie burger' },
  { match: 'international mexican taco rice asian', kw: 'taco, taco shell, taco seasoning, tortilla, mexican, salsa, enchilada, enchilada sauce, refried bean, bean, black bean, rice, soy sauce, coconut milk, curry, ramen, noodle, sriracha, teriyaki, quinoa' },
  { match: 'smoothie juice bar', kw: 'smoothie, solely bar, solely, fruit bar, juice, orange juice, kombucha, cold brew' },
  { match: 'cracker cookie', kw: 'cracker, cookie, graham cracker, rice cake, goldfish, oreo, snack' },
  { match: 'condiment dressing broth sauce soup', kw: 'dressing, salad dressing, condiment, broth, chicken broth, beef broth, vegetable broth, stock, chicken stock, soup, ketchup, mustard, mayo, mayonnaise, relish, pickle, olive, bbq sauce, hot sauce, vinegar, worcestershire' },
  { match: 'pasta italian', kw: 'pasta, spaghetti, ziti, penne, rigatoni, macaroni, mac and cheese, lasagna, orzo, linguine, fettuccine, ziti noodle, egg noodle, pasta sauce, tomato sauce, marinara, crushed tomato, tomato paste, pesto' },
  { match: 'chip pretzel', kw: 'chip, pretzel, potato chip, tortilla chip, pretzel stick, pretzel crisp, popcorn, dorito, cheeto, frito, veggie straw, pita chip' },
  { match: 'coffee cereal breakfast tea', kw: 'coffee, whole bean coffee, ground coffee, k cup, coffee filter, tea, cereal, chocolate cereal, oatmeal, oat, granola, pancake mix, syrup, maple syrup, hot chocolate' },
  { match: 'baking spice seasoning peanut nut', kw: 'peanut butter, almond butter, jelly, jam, nutella, honey, baking, baking staple, flour, sugar, brown sugar, baking soda, baking powder, yeast, vanilla, chocolate chip, cocoa, sprinkle, seasoning, spice, salt, black pepper, garlic powder, onion powder, cinnamon, oregano, cumin, paprika, oil, olive oil, vegetable oil, canola oil, cooking spray, breadcrumb, pumpkin, canned pumpkin, cornstarch, walnut, almond, pecan, raisin, applesauce, apple sauce' },
  { match: 'paper cleaning household laundry', kw: 'toilet paper, paper towel, tissue, napkin, paper plate, cleaning, cleaning supply, cleaner, sponge, dish soap, dishwasher pod, dishwasher detergent, laundry, laundry detergent, detergent, dryer sheet, bleach, wipe, clorox wipe, trash bag, garbage bag, ziploc, ziploc bag, sandwich bag, foil, aluminum foil, plastic wrap, parchment paper, hand soap, windex, swiffer' },
  { match: 'water beverage drink soda', kw: 'water, sparkling water, seltzer, soda, coke, pepsi, gatorade, lemonade, iced tea, juice, juice box, sports drink, beer, wine, liquid iv' },
  { match: 'snack candy', kw: 'snack, granola bar, protein bar, fruit snack, trail mix, nut, walnut, almond, cashew, pistachio, peanut, candy, chocolate, jerky, beef jerky, solely bar, solely, fruit bar, dried fruit, cracker, cookie, goldfish' },
  { match: 'electronic', kw: 'electronics, tv, battery, charger, cable, headphone, light bulb, printer ink, ink' },
  { match: 'pharmacy health beauty personal', kw: 'medicine, vitamin, tylenol, advil, ibuprofen, bandaid, shampoo, conditioner, body wash, soap, deodorant, toothpaste, toothbrush, floss, mouthwash, lotion, sunscreen, razor' },
  { match: 'pet dog cat', kw: 'dog food, cat food, dog treat, cat treat, cat litter, poop bag' },
  { match: 'baby', kw: 'diaper, baby wipe, formula, baby food' },
];

export function guessKeywords(zoneName, words) {
  const w = new Set(words(zoneName));
  const out = new Set();
  for (const c of CATS) if (words(c.match).some((m) => w.has(m))) for (const k of c.kw.split(', ')) out.add(k);
  return [...out].join(', ');
}

const cat = (m) => CATS.find((c) => c.match.startsWith(m)).kw;

const LAYOUT = [
  {
    slug: 'wegmans', name: 'Wegmans', color: 'green',
    zones: [
      ['bakery', 'Bakery & Breads', cat('bakery')],
      ['deli', 'Deli', cat('deli')],
      ['meat', 'Raw Meat', cat('meat')],
      ['produce', 'Produce', cat('produce')],
      ['cultured', 'Refrigerated Dips & Cultured Dairy', [cat('dip'), cat('cheese'), cat('dairy butter')].join(', ')],
      ['frozen', 'Frozen', cat('frozen')],
      ['international', 'International / Mexican & Rice', cat('international')],
      ['smoothies', 'Refrigerated Drinks & Fruit Bars', cat('smoothie')],
      ['crackers', 'Crackers & Cookies', cat('cracker')],
      ['condiments', 'Dressings, Condiments & Broth', cat('condiment')],
      ['milk-eggs', 'Milk & Eggs', cat('milk')],
      ['pasta', 'Pasta', cat('pasta')],
      ['chips', 'Chips & Pretzels', cat('chip')],
      ['coffee-cereal', 'Coffee & Cereal', cat('coffee')],
      ['baking', 'Peanut Butter, Baking & Seasonings', cat('baking')],
      ['paper-cleaning', 'Paper Goods & Cleaning', cat('paper')],
    ],
    usuals: ['Bread', 'Deli meat', 'Ground turkey', 'Vegetables', 'Fruit', 'Hummus', 'Cream cheese', 'Sour cream', 'Yogurt',
      'Fancy smoothies', 'Solely bars', 'Crackers', 'Cookies', 'Salad dressing', 'Condiments', 'Broth', 'Milk', 'Eggs', 'Pasta',
      'Chips', 'Pretzels', 'Cereal', 'Peanut butter', 'Baking staples', 'Seasonings', 'Toilet paper', 'Paper towels', 'Cleaning supplies'],
  },
  {
    slug: 'costco', name: 'Costco', color: 'blue',
    zones: [
      ['electronics', 'Electronics', cat('electronic')],
      ['center', 'Center Aisles & Kitchen', 'seasonal, kitchen, pan, pot, knife, tupperware, food storage container, towel, sheet, pillow, blanket, clothes, sock, shirt, toy, book, furniture, household, ' + cat('paper') + ', ' + cat('pharmacy') + ', ' + cat('baby')],
      ['chips', 'Chips', cat('chip')],
      ['cheese', 'Cheese', cat('cheese')],
      ['produce', 'Produce', cat('produce')],
      ['water', 'Water & Beverages', cat('water')],
      ['frozen-fridge', 'Frozen & Fridge', [cat('frozen'), cat('milk'), cat('dairy butter'), cat('dip'), cat('meat'), cat('deli'), 'refrigerated, smoothie'].join(', ')],
      ['pantry', 'General Pantry & Dry Food', [cat('bakery'), cat('international'), cat('condiment'), cat('pasta'), cat('coffee'), cat('baking'), cat('pet'), 'canned good, pantry'].join(', ')],
      ['snacks', 'Snacks', cat('snack')],
    ],
    usuals: ['Chips', 'Cheese', 'Vegetables', 'Water', 'Whole bean coffee', 'Butter', 'Walnuts', 'Snacks'],
  },
];

// Zones that keywords alone would put elsewhere (walnuts are a baking item in the pantry list).
const PINNED = { 'costco:walnuts': 'snacks' };

// Seeds carry timestamp 1, so any real edit from either phone always beats them.
export function seedRecords(itemId) {
  const out = {};
  const put = (id, f) => { out[id] = { f, t: Object.fromEntries(Object.keys(f).map((k) => [k, 1])) }; };
  LAYOUT.forEach((s, pos) => {
    put(`s:${s.slug}`, { name: s.name, color: s.color, pos, zones: s.zones.map(([z]) => `z:${s.slug}:${z}`) });
    for (const [z, name, kw] of s.zones) put(`z:${s.slug}:${z}`, { name, kw });
    s.usuals.forEach((name) => {
      const f = { name, usual: 1 };
      const pin = PINNED[`${s.slug}:${name.toLowerCase()}`];
      if (pin) f.zone = `z:${s.slug}:${pin}`;
      put(itemId(s.slug, name), f);
    });
  });
  return out;
}
