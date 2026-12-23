// General grocery knowledge, for things a store's own zones don't mention: what kind of thing is it,
// and which of this store's zones holds that kind of thing? Only used to guess; nothing here is saved.
import { CATS } from './seed.js';
import { plain, typo, words } from './words.js';

// Extra words for the groups in seed.js, brands included.
const MORE = {
  bakery: 'brioche, ciabatta, focaccia, flatbread, crumpet, scone, danish, eclair, cupcake, brownie, biscuit, cornbread, rye, pumpernickel, wrap, lavash, roti, hoagie, sub roll, dinner roll, texas toast, pie crust, coffee cake, daves killer bread, thomas, martins, kings hawaiian',
  deli: 'mortadella, capicola, pastrami, bologna, liverwurst, corned beef, chicken salad, tuna salad, egg salad, macaroni salad, coleslaw, sub, sandwich, sushi, charcuterie, soppressata, boars head, lunchable',
  meat: 'brisket, veal, duck, bison, ribeye, sirloin, filet, filet mignon, flank steak, skirt steak, pork chop, pork loin, tenderloin, wing, drumstick, bratwurst, brat, kielbasa, chorizo, hamburger, burger, patty, crab, lobster, scallop, clam, mussel, oyster, halibut, trout, haddock, mahi, catfish, calamari, anchovy, ham steak, stew meat, turkey burger, jimmy dean, perdue',
  produce: 'romaine, iceberg, spring mix, chard, bok choy, leek, fennel, artichoke, okra, parsnip, turnip, rutabaga, jicama, snap pea, snow pea, bean sprout, alfalfa, chive, thyme, rosemary, sage, tarragon, lemongrass, serrano, habanero, poblano, shishito, portobello, shiitake, cremini, yam, plantain, papaya, guava, fig, date, pomegranate, persimmon, apricot, nectarine, cantaloupe, honeydew, grapefruit, tangerine, mandarin, cutie, halo, cranberry, cherry tomato, coleslaw mix, edamame, tempeh, veggie tray, fruit tray, honeycrisp, gala, fuji, granny smith, russet, yukon gold, flower, bouquet, rose',
  dip: 'queso, spinach dip, french onion dip, baba ganoush, skyr, chobani, fage, oikos, siggis, activia, sabra, labneh, probiotic, philadelphia, pudding, jello',
  cheese: 'provolone, asiago, pepper jack, monterey jack, colby, colby jack, havarti, muenster, manchego, gruyere, blue cheese, gorgonzola, burrata, halloumi, queso fresco, cotija, babybel, velveeta, boursin, mascarpone, parm',
  dairy: 'ghee, half half, coffee creamer, land o lakes, kerrygold, cool whip, reddi wip, crescent roll, cinnamon roll, cookie dough, biscuit dough, pillsbury, country crock',
  milk: 'whole milk, skim milk, soy milk, cashew milk, lactaid, lactose free milk, eggnog, fairlife, oatly, silk, silk milk, chocolate milk, half gallon',
  frozen: 'gelato, sorbet, sherbet, ben jerry, haagen dazs, hot pocket, eggo, bagel bite, pizza roll, totino, digiorno, stouffer, lean cuisine, pierogi, potsticker, fish stick, onion ring, hash brown, tv dinner, ice pop, klondike, drumstick cone, cauliflower rice, corn dog, puff pastry, phyllo, impossible burger, beyond burger',
  international: 'tostada, tamale, mole, chipotle, adobo, green chile, chile, pinto bean, kidney bean, chickpea, garbanzo, lentil, jasmine rice, basmati, basmati rice, brown rice, couscous, farro, kimchi, miso, nori, seaweed, wasabi, hoisin, fish sauce, oyster sauce, sesame oil, rice noodle, udon, soba, wonton, panko, tikka masala, garam masala, naan bread, goya, old el paso, gochujang, chili crisp, sambal',
  smoothie: 'naked juice, bolthouse, apple juice, cranberry juice, grapefruit juice, pressed juice, apple cider, cider, protein shake, premier protein, iced coffee, green juice, simply orange, tropicana, vitamin c shot, ginger shot',
  cracker: 'ritz, triscuit, wheat thin, cheez it, saltine, club cracker, animal cracker, chips ahoy, nutter butter, fig newton, nilla wafer, wafer, shortbread, biscotti, ginger snap, water cracker, melba, matzo, teddy graham, belvita',
  condiment: 'ranch, italian dressing, caesar, balsamic, balsamic vinegar, apple cider vinegar, red wine vinegar, steak sauce, a1, tartar sauce, cocktail sauce, horseradish, aioli, sriracha mayo, tabasco, franks, cholula, buffalo sauce, wing sauce, gravy, bouillon, bone broth, ramen broth, campbell, progresso, tomato soup, chili, caper, sauerkraut, roasted red pepper, sun dried tomato, artichoke heart, heinz, hellmann, hidden valley, chick fil a sauce, honey mustard, dijon',
  pasta: 'farfalle, rotini, gnocchi, ravioli, tortellini, angel hair, cavatappi, shell, elbow, alfredo, alfredo sauce, vodka sauce, tomato puree, diced tomato, san marzano, barilla, rao, prego, ragu, kraft mac, velveeta shell, annie',
  chip: 'tostito, lay, ruffle, pringle, sun chip, corn chip, takis, funyun, smartfood, skinny pop, cape cod, kettle chip, bugle, combos, pork rind, pirate booty, stacy, corn nut, plantain chip',
  coffee: 'espresso, decaf, instant coffee, cold brew coffee, creamer packet, green tea, black tea, chai, matcha, herbal tea, cheerio, frosted flake, froot loop, lucky charm, raisin bran, special k, rice krispie, corn flake, grape nut, cinnamon toast crunch, muesli, cream of wheat, grit, pancake, waffle mix, breakfast bar, pop tart, nutri grain, instant oatmeal, starbucks, dunkin, keurig, nespresso, ovaltine, quaker',
  baking: 'almond flour, coconut flour, bread flour, powdered sugar, splenda, stevia, monk fruit, molasses, corn syrup, agave, shortening, crisco, lard, condensed milk, evaporated milk, cake mix, brownie mix, frosting, icing, food coloring, marshmallow, coconut flake, coconut, graham crust, gelatin, cream of tartar, almond extract, turmeric, nutmeg, clove, ginger powder, chili powder, cayenne, red pepper flake, bay leaf, everything bagel seasoning, italian seasoning, taco spice, rub, old bay, sesame seed, poppy seed, chia seed, flax seed, hemp heart, avocado oil, coconut oil, truffle oil, pam, jif, skippy, smucker, preserves, marmalade, fluff, sunflower butter, dried cranberry, craisin, canned fruit, fruit cup, pie filling, cupcake liner',
  paper: 'charmin, bounty, kleenex, cottonelle, paper bag, lunch bag, plastic cup, solo cup, plastic fork, plastic spoon, cutlery, straw, toothpick, freezer bag, storage bag, saran wrap, wax paper, tin foil, dawn, cascade, tide, tide pod, gain, downy, fabric softener, stain remover, oxiclean, shout, febreze, air freshener, candle, lysol, clorox, disinfectant, glass cleaner, toilet cleaner, toilet bowl cleaner, drain cleaner, drano, mr clean, magic eraser, scrub brush, mop, mop pad, broom, vacuum bag, glove, rubber glove, dish brush, dishwasher rinse, rinse aid, jet dry, garbage liner, compost bag, furniture polish, pledge, duster, lint roller, match, lighter, charcoal, lighter fluid',
  water: 'bottled water, spring water, coconut water, club soda, tonic, tonic water, ginger ale, ginger beer, sprite, dr pepper, mountain dew, root beer, la croix, lacroix, bubly, polar, spindrift, celsius, red bull, monster, energy drink, powerade, electrolyte, propel, crystal light, kool aid, capri sun, snapple, arizona, poland spring, dasani, fiji, white claw, hard seltzer, ipa, prosecco, champagne, chardonnay, cabernet, pinot, rose wine, vodka, tequila, whiskey, mixer, margarita mix',
  snack: 'kind bar, clif bar, larabar, rxbar, quest bar, granola bite, fruit leather, fruit roll up, gummy, gummy bear, sour patch, skittle, starburst, m m, reese, snicker, twix, kit kat, hershey, dove, lindt, ghirardelli, gum, mint gum, tic tac, altoid, lollipop, licorice, twizzler, caramel, dark chocolate, macadamia, hazelnut, brazil nut, mixed nut, sunflower seed, pumpkin seed, pepita, slim jim, beef stick, rice krispie treat, applesauce pouch, pudding cup, dried mango',
  electronic: 'aa battery, aaa battery, 9v battery, phone charger, usb, usb c, hdmi, extension cord, power strip, flashlight, printer paper, toner, earbud, speaker, sd card, smart plug, bulb, led bulb',
  pharmacy: 'aleve, motrin, aspirin, claritin, zyrtec, allegra, benadryl, allergy medicine, cold medicine, dayquil, nyquil, mucinex, sudafed, cough drop, cough syrup, halls, tum, pepto, pepto bismol, antacid, laxative, miralax, melatonin, multivitamin, vitamin d, vitamin c, fish oil, protein powder, collagen, probiotic pill, band aid, gauze, neosporin, hydrocortisone, thermometer, heating pad, contact solution, eye drop, chapstick, lip balm, face wash, cerave, cetaphil, moisturizer, cotton ball, cotton swab, q tip, qtip, nail polish, nail polish remover, makeup, makeup wipe, mascara, hair spray, hair gel, dry shampoo, hair tie, comb, hair brush, shaving cream, pad, tampon, liner, hand lotion, hand sanitizer, sanitizer, epsom salt, bath bomb, body lotion, listerine, crest, colgate, sensodyne, old spice, dove soap',
  pet: 'kibble, wet dog food, wet cat food, dog bone, rawhide, dog chew, greenie, milk bone, puppy pad, puppy food, kitten food, catnip, flea medicine, bird seed, fish food, hay, dog toy, cat toy, purina, blue buffalo, fancy feast, friskies, temptations, pedigree, tidy cat',
  baby: 'pull up, pamper, huggies, similac, enfamil, gerber, pacifier, baby bottle, bottle nipple, baby lotion, baby shampoo, baby powder, diaper cream, desitin, teether, baby puff, baby cereal, sippy cup, bib',
};
const KINDS = CATS.map((c) => ({ of: new Set(words(c.match)), terms: `${c.kw}, ${MORE[c.match.split(' ')[0]] || ''}`.split(/,\s*/).filter(Boolean).map(words) }));

// Every single word we know, and how it's normally spelled.
const SPELL = new Map();
for (const c of CATS) for (const w of plain(`${c.kw}, ${MORE[c.match.split(' ')[0]] || ''}`)) { const [s] = words(w); if (!SPELL.has(s)) SPELL.set(s, w); }
export const isWord = (w) => SPELL.has(w);

// "brocoli" -> { word: "broccoli", as: "Broccoli" }, or null if nothing is close.
export function spell(w) {
  if (SPELL.has(w)) return { word: w, as: SPELL.get(w) };
  if (w.length < 5) return null; // too short to be sure: tires are not Tide
  let best = null;
  for (const [k, as] of SPELL) if (typo(w, k) && (!best || Math.abs(k.length - w.length) < Math.abs(best.word.length - w.length))) best = { word: k, as };
  return best;
}

// The longest phrase wins ("dog food" is for the dog), and on a tie the later one, as in core.guessZone.
function kindOf(w) {
  let best = null;
  let top = 0;
  for (const k of KINDS) for (const t of k.terms) for (let i = 0; i + t.length <= w.length; i++) {
    if (!t.every((x, j) => x === w[i + j])) continue;
    const score = t.length * 100 + i + t.length + (t[0] === 'frozen' ? 1000 : 0);
    if (score > top) { best = k; top = score; }
  }
  return best;
}
// Which zone holds that kind of thing: by the zone's name first, then by what it's said to hold.
export function zoneByKind(zones, w, holds) {
  const k = kindOf(w) || kindOf(w.map((x) => spell(x)?.word || x));
  if (!k) return null;
  let best = null;
  let top = 0;
  for (const z of zones) {
    const named = words(z.name).filter((x) => k.of.has(x)).length;
    const has = new Set(holds(z).map((t) => t.join(' ')));
    const score = named * 100 + k.terms.filter((t) => has.has(t.join(' '))).length;
    if (score > top && (named || score >= 3)) { best = z.id; top = score; }
  }
  return best;
}
