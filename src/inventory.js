const RAW_FOOD = 'raw food';
const GROCERY = 'grocery (food & non-food)';
const buckets = [RAW_FOOD, GROCERY];
const untrackedNames = ['ice', 'water', 'ice cubes', 'cube ice', 'tube ice', 'drinking water', 'bottled water', 'purified water', 'mineral water'];
const nonFoodPattern = /^(?:alcohol|bleach|chlorine|detergent|dish\s*liquid|dishwashing\s*liquid|downy|fabric\s*conditioner|foil|aluminum\s*foil|cling\s*wrap|garbage\s*bag|trash\s*bag|gasul|lpg|napkin|tissue|paper\s*towel|plastic\s*(?:bag|cup|gloves)(?:\s*\([^)]*\))?|gloves|powder|soap|sponge|straw|toothpick|uling|charcoal|zonrox)$/i;
const tracksStock = (name) => !untrackedNames.includes(String(name).trim().replace(/\s+/g, ' ').toLowerCase());
const isFoodIngredient = (name) => tracksStock(name) && !nonFoodPattern.test(String(name).trim().replace(/\s+/g, ' '));
const trackedSql = (alias = '') => `lower(regexp_replace(btrim(${alias}name), '\\s+', ' ', 'g')) NOT IN (${untrackedNames.map(name => `'${name}'`).join(',')})`;
module.exports = { RAW_FOOD, GROCERY, buckets, tracksStock, isFoodIngredient, trackedSql };
