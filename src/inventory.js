const RAW_FOOD = 'raw food';
const GROCERY = 'grocery (food & non-food)';
const buckets = [RAW_FOOD, GROCERY];
const untrackedNames = ['ice', 'water', 'ice cubes', 'cube ice', 'tube ice', 'drinking water', 'bottled water', 'purified water', 'mineral water'];
const tracksStock = (name) => !untrackedNames.includes(String(name).trim().replace(/\s+/g, ' ').toLowerCase());
const trackedSql = (alias = '') => `lower(regexp_replace(btrim(${alias}name), '\\s+', ' ', 'g')) NOT IN (${untrackedNames.map(name => `'${name}'`).join(',')})`;
module.exports = { RAW_FOOD, GROCERY, buckets, tracksStock, trackedSql };
