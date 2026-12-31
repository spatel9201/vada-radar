/* Vada Radar — curated ids for the Cloudflare Worker API (worker.js).
   Data lives in data.js; this file mirrors the pieces the Worker needs to
   validate votes, reviews, pins, reports and map bounds.

   If you add, rename or remove a stall or rank tag in data.js, update this
   file too and redeploy the Worker. server.js and moderate.js still read
   data.js directly. */

export const BOUNDS = { south: 18.85, west: 72.72, north: 19.55, east: 73.3 };

export const STALL_NAMES = {
  ashok: "Ashok Vada Pav",
  aram: "Aram Vada Pav",
  cto: "CTO Vada Pav",
  soam: "Soam",
  vinay: "Vinay Health Home",
  panshikar: "Panshikar Aahar",
  "panshikar-vileparle": "Panshikar Sweets & Snacks",
  "panshikar-ghatkopar": "Panshikar Tasteaurant",
  borkar: "Borkar Vada Pav",
  ladusamrat: "Mumbai Ladu Samrat",
  graduate: "Graduate Vada Pav",
  "graduate-byculla-east": "Graduate Vada Pav",
  bhatti: "Shree Vithal Vadapav (Bhatti)",
  manchekar: "Manchekar Vadapav Center",
  shreekrishna_dadar: "Shree Krishna Batatawada",
  aaswad: "Aaswad Upahar & Mithai Gruh",
  mamakane: "Mama Kane's Swatchha Upahar Griha",
  shivtirth: "Shivtirth Vadapav (Vasaikar)",
  shankar: "Shankar Vada Pav (Bandra King)",
  shreekrishna_bandra: "Shree Krishna Fast Food",
  anand: "Anand Stall",
  shivaji_vileparle: "Shivaji Vada Pav",
  babu: "Babu Vada Pav",
  "babu-chakala": "Babu Vada Pav",
  "babu-midc": "Babu Vada Pav",
  jaimaharashtra: "Jai Maharashtra Vada Pav",
  lataz: "Lataz Vadapav",
  "lataz-chakala": "Lataz Vadapav",
  "lataz-marol": "Lataz Vadapav",
  sapre: "Sapre & Sons",
  mmmithaiwala: "MM Mithaiwala",
  kaka: "Kaka Vadapav",
  mangesh: "Mangesh Vada Pav",
  pipasa: "Pipasa",
  bhau: "Bhau Vada Pav",
  "bhau-mulund": "Bhau Vada Pav",
  "bhau-ghatkopar": "Bhau Vada Pav",
  kalidas: "Famous Masala Vada Pav (Kalidas)",
  laxman: "Laxman's Om Vada Pav",
  nandu: "Nandu (Aunty) Vada Pav",
  kulswami: "Kulswami Vadapav Shop",
  vadapavcafe: "Vadapav Cafe (Shirke Vadapav)",
  "gajanan-thane": "Gajanan Vada Pav",
  kunjvihar: "Kunj Vihar Restaurant & Sweets",
  "rajmata-thane": "Rajmata Vadapav Center",
  "khidki-kalyan": "Khidki Vada",
  "paresh-virar": "Shree Sadguru Krupa - Paresh Vada Pav Center"
};

export const STALL_IDS = new Set(Object.keys(STALL_NAMES));

export const TAG_IDS = new Set(["vada", "crisp", "garlic", "green", "sweet", "value"]);
