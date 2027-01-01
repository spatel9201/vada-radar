/* Vada Radar — curated Mumbai and MMR data.
   Curated stalls were checked in December 2026 against public food guides and listings.
   Map pins are approximate. Always check hours and location before you travel.
   If you add, rename or remove a stall, update catalog.js (Worker API) and the static
   hit list in index.html (search engines and no-JS visitors) to match. */
window.VADA_DATA = {
  bounds: { south: 18.85, west: 72.72, north: 19.55, east: 73.3 },
  landmarks: [
    { id: "csmc", name: "CSMT station", region: "South Mumbai", lat: 18.9398, lng: 72.8355 },
    { id: "gateway", name: "Gateway of India", region: "South Mumbai", lat: 18.9220, lng: 72.8347 },
    { id: "colaba", name: "Colaba Causeway", region: "South Mumbai", lat: 18.9228, lng: 72.8315 },
    { id: "marine", name: "Marine Drive", region: "South Mumbai", lat: 18.9430, lng: 72.8230 },
    { id: "chowpatty", name: "Girgaon Chowpatty", region: "South Mumbai", lat: 18.9556, lng: 72.8118 },
    { id: "dadar", name: "Dadar station (West)", region: "Central Mumbai", lat: 19.0186, lng: 72.8443 },
    { id: "shivajipark", name: "Shivaji Park", region: "Central Mumbai", lat: 19.0268, lng: 72.8382 },
    { id: "lalbaug", name: "Lalbaug", region: "Central Mumbai", lat: 18.9960, lng: 72.8360 },
    { id: "bandra", name: "Bandra station", region: "Western suburbs", lat: 19.0550, lng: 72.8407 },
    { id: "juhu", name: "Juhu Beach", region: "Western suburbs", lat: 19.0988, lng: 72.8265 },
    { id: "vileparle", name: "Vile Parle station", region: "Western suburbs", lat: 19.0993, lng: 72.8477 },
    { id: "andheri", name: "Andheri station", region: "Western suburbs", lat: 19.1197, lng: 72.8464 },
    { id: "goregaon", name: "Goregaon station (West)", region: "Western suburbs", lat: 19.1650, lng: 72.8483 },
    { id: "malad", name: "Malad station (West)", region: "Western suburbs", lat: 19.1867, lng: 72.8483 },
    { id: "borivali", name: "Borivali station (West)", region: "Western suburbs", lat: 19.2307, lng: 72.8567 },
    { id: "bkc", name: "Bandra Kurla Complex", region: "Eastern suburbs", lat: 19.0650, lng: 72.8680 },
    { id: "powai", name: "Powai (Hiranandani)", region: "Eastern suburbs", lat: 19.1176, lng: 72.9060 },
    { id: "ghatkopar", name: "Ghatkopar station", region: "Eastern suburbs", lat: 19.0864, lng: 72.9082 },
    { id: "chembur", name: "Chembur station", region: "Eastern suburbs", lat: 19.0625, lng: 72.8995 },
    { id: "mulund", name: "Mulund station", region: "Eastern suburbs", lat: 19.1726, lng: 72.9560 }
  ],
  rankTags: [
    { id: "vada", label: "The vada" },
    { id: "crisp", label: "Crisp crust" },
    { id: "garlic", label: "Dry garlic chutney" },
    { id: "green", label: "Green chutney" },
    { id: "sweet", label: "Sweet chutney" },
    { id: "value", label: "Paisa vasool" }
  ],
  stalls: [
    {
      id: "ashok",
      name: "Ashok Vada Pav",
      area: "Dadar West",
      address: "Kashinath Dhuru Marg, near Kirti College",
      lat: 19.0205197,
      lng: 72.8313766,
      mustTry: "Chura pav",
      note: "Dadar's queue-worthy legend: soft pav, three chutneys and a generous shower of crisp besan chura.",
      since: "1978"
    },
    {
      id: "aram",
      name: "Aram Vada Pav",
      area: "Fort",
      address: "Capital Cinema Building, 126 Dr Dadabhai Naoroji Rd, opposite CSMT",
      lat: 18.9395191,
      lng: 72.8344889,
      mustTry: "Butter-grilled cheese vada pav",
      note: "A South Bombay institution opposite CSMT, famous for its garlic chutney and generous, lunch-sized vadas."
    },
    {
      id: "cto",
      name: "CTO Vada Pav",
      area: "Fort",
      address: "Outside Central Telegraph Office, Mahatma Gandhi Road, near Flora Fountain",
      lat: 18.9328748,
      lng: 72.8310370,
      mustTry: "Classic with fiery garlic chutney",
      note: "A quick, pocket-friendly Fort stop near Flora Fountain. The dry garlic chutney brings real heat."
    },
    {
      id: "soam",
      name: "Soam",
      area: "Chowpatty",
      address: "Sadguru Sadan, Babulnath Road",
      lat: 18.9574682,
      lng: 72.8089759,
      mustTry: "Khopoli batata vada plate",
      note: "A sit-down take on the street classic: thin-crust Khopoli vadas, pav and chutneys served separately to build your own."
    },
    {
      id: "vinay",
      name: "Vinay Health Home",
      area: "Girgaon",
      address: "Jawahar Mansion, Dr Babasaheb Jayakar Marg, Thakurdwar Road",
      lat: 18.9530100,
      lng: 72.8252442,
      mustTry: "Batata vada + kothimbir vadi",
      note: "Old-school Girgaon flavours with a punchy, slightly sweet potato filling. Regulars also swear by the kothimbir vadi."
    },
    {
      id: "panshikar",
      name: "Panshikar Aahar",
      area: "Girgaon",
      address: "Gordhandas Building, Jagannath Shankar Seth Road, Opera House",
      lat: 18.9551035,
      lng: 72.8189439,
      mustTry: "Vada pav + mawa modak",
      note: "A 1921 family favourite for mithai and Maharashtrian snacks. Come hungry and leave room for something sweet.",
      since: "1921"
    },
    {
      id: "panshikar-vileparle",
      name: "Panshikar Sweets & Snacks",
      area: "Vile Parle East",
      address: "Kadamgiri Complex, 5 Hanuman Road, Vishnu Prasad Society, Navpada",
      lat: 19.1038612,
      lng: 72.8518305,
      mustTry: "Vada pav + mawa modak",
      note: "Panshikar's Vile Parle East snack shop on Hanuman Road, serving vada pav, misal and Maharashtrian sweets."
    },
    {
      id: "panshikar-ghatkopar",
      name: "Panshikar Tasteaurant",
      area: "Ghatkopar East",
      address: "Shop 2, Shiv Niwas Building, Mahatma Gandhi Road, near Rajawadi signal",
      lat: 19.0794495,
      lng: 72.9039707,
      mustTry: "Vada pav + mawa modak",
      note: "Panshikar's Ghatkopar East outlet near Rajawadi signal, with vada pav, misal and sweets from the same family brand."
    },
    {
      id: "borkar",
      name: "Borkar Vada Pav",
      area: "Girgaon",
      address: "3 Kanbai Vidyarthi Bhavan, Khadilkar Road, opposite Navakal Press",
      lat: 18.9548852,
      lng: 72.8230677,
      mustTry: "Classic vada pav",
      note: "Six decades in the same Girgaon lane, now run by the third generation. The classic beats the fancier versions.",
      since: "1960s"
    },
    {
      id: "ladusamrat",
      name: "Mumbai Ladu Samrat",
      area: "Lalbaug",
      address: "Shop 1, Habib Terrace, Dr Babasaheb Ambedkar Road, Ganesh Gully",
      lat: 18.9946570,
      lng: 72.8368154,
      mustTry: "Vada pav + piyush",
      note: "A Lalbaug institution for Maharashtrian snacks. Grab a vada pav and wash it down with chilled, saffron-scented piyush."
    },
    {
      id: "graduate",
      name: "Graduate Vada Pav",
      area: "Byculla",
      address: "Narayan Bhuvan, Shop 4, Cross Lane, NM Joshi Marg",
      lat: 18.9778316,
      lng: 72.8318476,
      mustTry: "Toasted vada pav with thecha",
      note: "A clean, friendly Byculla shop serving since 1993. Ask for the hand-pounded chilli-garlic thecha.",
      since: "1993"
    },
    {
      id: "graduate-byculla-east",
      name: "Graduate Vada Pav",
      area: "Byculla East",
      address: "Shop 29, Haji Ghani Building, Dr Babasaheb Ambedkar Road, opposite Byculla station (East)",
      lat: 18.9767915,
      lng: 72.8332124,
      mustTry: "Toasted vada pav with thecha",
      note: "Graduate's second Byculla counter, right outside the station's east exit. Same toasted vada pav and chilli-garlic thecha."
    },
    {
      id: "bhatti",
      name: "Shree Vithal Vadapav (Bhatti)",
      area: "Sewri",
      address: "No. 46, Sewri Koliwada Road",
      lat: 18.9997478,
      lng: 72.8568552,
      mustTry: "Wood-fired bhatti vada pav",
      note: "Vadas fried over a wood-fired bhatti, served with dal vada, mirchi bhaji and coconut-garlic chutneys.",
      since: "1955"
    },
    {
      id: "manchekar",
      name: "Manchekar Vadapav Center",
      area: "Worli",
      address: "GM Bhosale Marg, BDD Chawls, opposite Jambori Maidan",
      lat: 19.0023965,
      lng: 72.8195975,
      mustTry: "Hot classic, newspaper-wrapped",
      note: "Serving Worli since 1968, with hot vadas, a little standing room and takeaways wrapped in old-school newspaper.",
      since: "1968"
    },
    {
      id: "shreekrishna_dadar",
      name: "Shree Krishna Batatawada",
      area: "Dadar West",
      address: "7A, Radha Niwas, Chhabildas Road",
      lat: 19.0202776,
      lng: 72.8424826,
      mustTry: "Batata vada + patti samosa",
      note: "A busy Dadar snack shop near the station, known for hot batata vadas, crisp patti samosas and moong bhajiyas."
    },
    {
      id: "aaswad",
      name: "Aaswad Upahar & Mithai Gruh",
      area: "Dadar West",
      address: "Sanskruti Building, Gadkari Chowk, opposite Shiv Sena Bhavan",
      lat: 19.0256504,
      lng: 72.8405857,
      mustTry: "Vada pav in a takeaway box",
      note: "A sit-down Maharashtrian favourite since 1986, serving a neat boxed vada pav alongside misal and kothimbir vadi.",
      since: "1986"
    },
    {
      id: "mamakane",
      name: "Mama Kane's Swatchha Upahar Griha",
      area: "Dadar West",
      address: "222 Smruti Kunj, Senapati Bapat Marg, near Kabutar Khana",
      lat: 19.0182132,
      lng: 72.8417598,
      mustTry: "Batata vada, old-school style",
      note: "A Dadar eating house from 1910 that has served batata vada since 1928. Come for a slow, nostalgic bite.",
      since: "1910"
    },
    {
      id: "shivtirth",
      name: "Shivtirth Vadapav (Vasaikar)",
      area: "Shivaji Park",
      address: "Swatantryaveer Savarkar Road, inside Shivaji Park",
      lat: 19.0266862,
      lng: 72.8367789,
      mustTry: "Aloo bhajiya pav",
      note: "An open-air park stall that opens at 3:30 pm. Thin-crust vadas, hot bhajiyas and a side of sea breeze."
    },
    {
      id: "shankar",
      name: "Shankar Vada Pav (Bandra King)",
      area: "Bandra West",
      address: "Guru Nanak Road, near Bandra Talao",
      lat: 19.0571745,
      lng: 72.8363892,
      mustTry: "Masala vada pav + moong bhajiya",
      note: "A Bandra Talao fixture since 1975, now also called Bandra King. Order the masala vada pav with a moong dal bhajiya.",
      since: "1975"
    },
    {
      id: "shreekrishna_bandra",
      name: "Shree Krishna Fast Food",
      area: "Bandra East",
      address: "Shop 31, Ashapura Building, opposite Hallmark, near Guru Nanak Hospital",
      lat: 19.0602979,
      lng: 72.8524445,
      mustTry: "Ghaati masala vada pav",
      note: "A lunch-rush favourite in Bandra East. Regulars skip the wet chutneys and ask for the dry garlic-chilli ghaati masala."
    },
    {
      id: "anand",
      name: "Anand Stall",
      area: "Juhu",
      address: "VM Road, opposite Options Mall, JVPD Scheme",
      lat: 19.1039549,
      lng: 72.8316481,
      mustTry: "Butter vada pav",
      note: "The Mithibai institution relocated to Juhu. Its buttered, grilled vada pav still draws a crowd, along with the famous dosas.",
      since: "1978"
    },
    {
      id: "shivaji_vileparle",
      name: "Shivaji Vada Pav",
      area: "Vile Parle West",
      address: "Gulmohar Road No. 1, outside Mithibai College",
      lat: 19.1029,
      lng: 72.8367,
      mustTry: "Cheese schezwan vada pav",
      note: "The college-corner favourite for buttered classics and cheesy, schezwan twists. Best when the rush is on and the vadas are fresh."
    },
    {
      id: "babu",
      name: "Babu Vada Pav",
      area: "Vile Parle East",
      address: "Hanuman Road, Satsang CHSL, Navpada",
      lat: 19.1031254,
      lng: 72.8482053,
      mustTry: "Patti samosa + kothimbir vadi",
      note: "Born in a school canteen and loved for generations. The vada pav is comforting; the patti samosa and kothimbir vadi are must-adds.",
      since: "1960s"
    },
    {
      id: "babu-chakala",
      name: "Babu Vada Pav",
      area: "Chakala",
      address: "Shop 2, Janai Apartment, Tarun Bharat Road, J.B. Nagar, Chakala, Andheri East",
      lat: 19.1076929,
      lng: 72.8611804,
      mustTry: "Patti samosa + kothimbir vadi",
      note: "Babu's Chakala branch on Tarun Bharat Road. The same comforting vada pav, with patti samosa and kothimbir vadi on the side."
    },
    {
      id: "babu-midc",
      name: "Babu Vada Pav",
      area: "Andheri East",
      address: "Central Road, MIDC, near Seepz, Andheri East",
      lat: 19.1243193,
      lng: 72.8721372,
      mustTry: "Patti samosa + kothimbir vadi",
      note: "Babu's MIDC counter on Central Road near Seepz, handy for a quick vada pav, patti samosa or kothimbir vadi."
    },
    {
      id: "jaimaharashtra",
      name: "Jai Maharashtra Vada Pav",
      area: "Andheri West",
      address: "Shop 1 & 2, beside Apna Bazar, JP Road, Azad Nagar",
      lat: 19.1279490,
      lng: 72.8326590,
      mustTry: "Aloo vada pav with garlic chutney",
      note: "No cheese, no schezwan, no fuss. This Azad Nagar counter does the plain aloo vada pav with superb garlic chutney and thecha."
    },
    {
      id: "lataz",
      name: "Lataz Vadapav",
      area: "Andheri East",
      address: "Kanoji Angre Road, Sai Wadi, near Tele Gully signal",
      lat: 19.1148063,
      lng: 72.8502988,
      mustTry: "Butter vada pav",
      note: "A late-ish Andheri East favourite for buttery, griddle-toasted vada pav, with peri-peri and cheese versions for the brave."
    },
    {
      id: "lataz-chakala",
      name: "Lataz Vadapav",
      area: "Chakala",
      address: "Shop 8, Link Road, AG Road, near Solitaire Corporate Park, opposite JMD Skoda showroom",
      lat: 19.1115963,
      lng: 72.8590578,
      mustTry: "Butter vada pav",
      note: "Lataz's Chakala branch near Solitaire Corporate Park. Buttery, griddle-toasted pav, plus cheese and peri-peri twists for the brave."
    },
    {
      id: "lataz-marol",
      name: "Lataz Vadapav",
      area: "Marol MIDC",
      address: "Shop G10, Building R4, Akruti Nirman, Road No. 7, near ESIC office, Marol MIDC",
      lat: 19.1178183,
      lng: 72.8720251,
      mustTry: "Butter vada pav",
      note: "Lataz's Marol MIDC counter in Akruti Nirman. A quick butter vada pav or cheese burst near the ESIC office."
    },
    {
      id: "sapre",
      name: "Sapre & Sons",
      area: "Goregaon West",
      address: "6/7 Jaykar Smruti, Aarey Road, Piramal Nagar",
      lat: 19.1667230,
      lng: 72.8474761,
      mustTry: "Batata vada + kothimbir vadi",
      note: "A Goregaon West institution from 1970 for old-school Maharashtrian snacks, misal and thalipeeth. The batata vada is a classic.",
      since: "1970"
    },
    {
      id: "mmmithaiwala",
      name: "MM Mithaiwala",
      area: "Malad West",
      address: "Vasanti Bhavan, Kasturba Road, opposite Malad station",
      lat: 19.1870122,
      lng: 72.8483496,
      mustTry: "Vada pav + Punjabi lassi",
      note: "A sweet shop right opposite Malad station. The vada pav is a quick commuter hit; pair it with the famous thick lassi."
    },
    {
      id: "kaka",
      name: "Kaka Vadapav",
      area: "Kandivali West",
      address: "Opposite Milan Sweets, Sector 8, Kandivali West",
      lat: 19.2157385,
      lng: 72.8210774,
      mustTry: "Vada pav + moong vada",
      note: "A tiny neighbourhood stall with a big local following for crisp, freshly fried vadas and a fiery chutney kick."
    },
    {
      id: "mangesh",
      name: "Mangesh Vada Pav",
      area: "Borivali West",
      address: "Opposite Madhur Society, Babhai Naka",
      lat: 19.2276443,
      lng: 72.8482879,
      mustTry: "Vada pav with green thecha",
      note: "A Borivali evening ritual. Turn up after 3:45 pm for crisp vadas, fiery thecha and patti samosas that keep the queue moving."
    },
    {
      id: "pipasa",
      name: "Pipasa",
      area: "Borivali West",
      address: "70 Goyal Shopping Arcade, Swami Vivekanand Road, opposite Borivali station",
      lat: 19.2288638,
      lng: 72.8558872,
      mustTry: "Vada pav + Punjabi lassi",
      note: "Right outside Borivali station, so the queue moves fast. Order a classic vada pav and a chilled glass of Punjabi lassi."
    },
    {
      id: "bhau",
      name: "Bhau Vada Pav",
      area: "Bhandup West",
      address: "Chhatrapati Shivaji Maharaj Talav, Gadhav Naka, Sarvodaya Nagar",
      lat: 19.1477475,
      lng: 72.9295934,
      mustTry: "Jumbo vada pav",
      note: "The original Bhau counter in Bhandup. Go for the jumbo vada pav with extra dry garlic chutney, chopped onion and a green chilli."
    },
    {
      id: "bhau-mulund",
      name: "Bhau Vada Pav",
      area: "Mulund West",
      address: "Shop 1, Patil Bhavan, Netaji Subhash Chandra Road, near Mulund station",
      lat: 19.1735386,
      lng: 72.9562663,
      mustTry: "Jumbo vada pav",
      note: "Bhau's Mulund branch, a short walk from Mulund station. Big, crisp vadas with dry garlic-coconut chutney and chopped onion."
    },
    {
      id: "bhau-ghatkopar",
      name: "Bhau Vada Pav",
      area: "Ghatkopar West",
      address: "Shop 4, Meena Niwas, near Ghatkopar metro station, Kapol Wadi",
      lat: 19.0862712,
      lng: 72.9083831,
      mustTry: "Jumbo vada pav",
      note: "The Ghatkopar branch of the Bhau chain, beside Ghatkopar metro station. Known for jumbo vadas with dry garlic-coconut chutney."
    },
    {
      id: "kalidas",
      name: "Famous Masala Vada Pav (Kalidas)",
      area: "Mulund West",
      address: "Purushottam Kheraj Road, opposite Kalidas Auditorium",
      lat: 19.1731601,
      lng: 72.9495387,
      mustTry: "Masala vada pav",
      note: "Mulund's Khau Galli star: buttered, masala-toasted pav stuffed with a hot vada and served with coconut chutney."
    },
    {
      id: "laxman",
      name: "Laxman's Om Vada Pav",
      area: "Ghatkopar East",
      address: "Shop 6-7, Satikrupa Shopping Centre, Garodia Nagar",
      lat: 19.0758363,
      lng: 72.9110370,
      mustTry: "Butter vada pav or Jain vada pav",
      note: "A Garodia Nagar crowd-puller with Jain and half-Jain vada pav, plus cheese, Maggi and other playful twists."
    },
    {
      id: "nandu",
      name: "Nandu (Aunty) Vada Pav",
      area: "Chembur",
      address: "Outside Solitaire Apartment 8, 435 DK Sandu Marg, Chembur Gaothan",
      lat: 19.0568453,
      lng: 72.8978707,
      mustTry: "Vada pav + moong bhajiya",
      note: "Aunty's evening stall runs from 4 pm and often sells out. Tangy green chutney, garlic-red chutney and generous vadas.",
      since: "1986"
    },
    {
      id: "kulswami",
      name: "Kulswami Vadapav Shop",
      area: "Chunabhatti",
      address: "NS Mankikar Road, Bhagnari Society, near Chunabhatti bus depot",
      lat: 19.0514086,
      lng: 72.8689152,
      mustTry: "Jumbo vada pav or Jain vada pav",
      note: "A low-key Chunabhatti stop minutes from the station, known for big, hot vadas and a Jain option. Evenings are best."
    },
    {
      id: "vadapavcafe",
      name: "Vadapav Cafe (Shirke Vadapav)",
      area: "Kurla West",
      address: "Ganesh Baug Lane, near Kurla police station, Kurla West",
      lat: 19.0653289,
      lng: 72.8753443,
      mustTry: "Butter vada pav",
      note: "A tidy Kurla pit stop with lightly toasted pav and a three-chutney stack. The butter version is the crowd favourite."
    },
    {
      id: "gajanan-thane",
      name: "Gajanan Vada Pav",
      area: "Thane West",
      address: "Chhatrapati Sambhaji Rd, Vishnu Nagar, Naupada, Thane West 400602",
      lat: 19.1899906,
      lng: 72.9695658,
      mustTry: "Vada pav with yellow besan chutney",
      note: "A Naupada institution since 1978, known for its yellow besan chutney and green chilli thecha. The stall also runs outlets in Kopri, Jambli Naka, B-cabin and Parel.",
      since: "1978"
    },
    {
      id: "kunjvihar",
      name: "Kunj Vihar Restaurant & Sweets",
      area: "Thane West",
      address: "Prabhavati Bhawan, Thane Station Rd, opposite Ashok Talkies, Thane West 400602",
      lat: 19.1875821,
      lng: 72.9769893,
      mustTry: "Jumbo vada pav",
      note: "A Thane station landmark since 1958, run as a snack house and sweet shop. The jumbo vada pav is the order, with misal and lassi on the side.",
      since: "1958"
    },
    {
      id: "rajmata-thane",
      name: "Rajmata Vadapav Center",
      area: "Thane West",
      address: "Sridhar Building, Ram Maruti Rd, opposite Bank of Baroda, Ghantali, Naupada, Thane West 400602",
      lat: 19.1890393,
      lng: 72.9724960,
      mustTry: "Vada pav with yellow dal chutney",
      note: "A Ram Maruti Road favourite for its three chutneys: a special yellow dal chutney, green chilli thecha and dry red chutney. Samosa pav is also popular."
    },
    {
      id: "khidki-kalyan",
      name: "Khidki Vada",
      area: "Kalyan West",
      address: "Khidkivada, Tilak Chowk, Kalyan 421301",
      lat: 19.2436001,
      lng: 73.1268428,
      mustTry: "Classic vada pav",
      note: "A tiny Kalyan West stall that serves its vada pav from a window (khidki). Order at the counter and eat it hot."
    },
    {
      id: "paresh-virar",
      name: "Shree Sadguru Krupa - Paresh Vada Pav Center",
      area: "Virar West",
      address: "Shop 1, Unique Empire, Chintamani Vihar, Tirupati Nagar, Virar West 401303",
      lat: 19.4535117,
      lng: 72.8018133,
      mustTry: "Classic vada pav",
      note: "A neighbourhood favourite in Tirupati Nagar, Virar West, for hot vada pav and chutney. A second Paresh outlet sits on Nageshwar Mandir Road in Chorghe Wadi."
    }
  ]
};
