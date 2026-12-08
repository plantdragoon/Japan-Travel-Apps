// Where's Josh? 🇯🇵 • Japan Travel Family & Friends Tracker Widget
// Designed for iOS Scriptable (Large / Medium Widget + Standalone Family View)
// Keeps friends & family updated on Josh's location, live status, sleep/wake hours, hotels, and accurate flights.
// 100% self-contained: Contains ZERO links to Josh's private travel document.

// -------------------------------------------------------------
// USER CONFIGURATION & PREFERENCES
// -------------------------------------------------------------
// Live Web Dashboard URL (GitHub Pages travel tracker)
const WEB_DASHBOARD_URL = "https://plantdragoon.github.io/Japan-Travel-Apps/";

// Live Dynamic Feed URL (Google Apps Script read-only micro-API)
const DYNAMIC_FEED_URL = "https://script.google.com/macros/s/AKfycbw6r0Teb_b1r_zarywIeLrYJhgF_NO6vW0muCKti64YB7Ir6hs6SXgZe81vnY8t14uyMA/exec";

// Flight Tracker Provider: "flightaware" (Live radar tracking) | "google" (Google Flight Status)
const FLIGHT_TRACKER_MODE = "flightaware";

// Materia UI (bruceblay/materia-ui) Sprite Icons — cached locally for offline use
const MATERIA_SPRITE_BASE = "https://raw.githubusercontent.com/bruceblay/materia-ui/main/packages/css/sprites/";
const MATERIA_SPRITE_FILES = {
  magic: "orb-magic.png",
  support: "orb-support.png",
  command: "orb-command.png",
  independent: "orb-independent.png",
  summon: "orb-summon.png",
  hand: "hand.png"
};

async function loadMateriaAssets() {
  let images = {};
  let dataUris = {};
  let fm = null;
  let dir = "";
  try {
    fm = FileManager.local();
    dir = fm.documentsDirectory();
  } catch (e) {}

  await Promise.all(Object.keys(MATERIA_SPRITE_FILES).map(async (key) => {
    let file = MATERIA_SPRITE_FILES[key];
    let remoteUrl = MATERIA_SPRITE_BASE + file;
    let cachePath = (fm && dir) ? fm.joinPath(dir, "materia_sprite_" + file) : "";
    let data = null;

    try {
      if (fm && cachePath && fm.fileExists(cachePath)) {
        data = fm.read(cachePath);
      } else {
        let req = new Request(remoteUrl);
        req.timeoutInterval = 3;
        let fetched = await req.load();
        if (fetched && fetched.getBytes().length > 100) {
          data = fetched;
          if (fm && cachePath) fm.write(cachePath, fetched);
        }
      }
      if (data) {
        images[key] = Image.fromData(data);
        dataUris[key] = "data:image/png;base64," + data.toBase64String();
      } else {
        dataUris[key] = remoteUrl;
      }
    } catch (e) {
      dataUris[key] = remoteUrl;
    }
  }));

  return { images, dataUris };
}

function materiaIconHtml(dataUris, key, size = 16, widthOverride = null) {
  let src = (dataUris && dataUris[key]) ? dataUris[key] : (MATERIA_SPRITE_BASE + (MATERIA_SPRITE_FILES[key] || "orb-magic.png"));
  let w = widthOverride || size;
  return `<img src="${src}" width="${w}" height="${size}" alt="" style="image-rendering: pixelated; vertical-align: middle; flex-shrink: 0; filter: drop-shadow(1px 1px 0 #000);" />`;
}

// -------------------------------------------------------------
// VERIFIED FLIGHT TRACKER ROUTING & LIVE SYNC STATE
// -------------------------------------------------------------
const LIVE_TRIP_TIMES = {
  departureDate: new Date("2027-03-21T07:00:00-05:00"),
  outboundDepMs: new Date("2027-03-21T11:10:00-05:00").getTime(),
  outboundMidMs: new Date("2027-03-21T18:00:00-05:00").getTime(),
  japanArrivalMs: new Date("2027-03-22T15:25:00+09:00").getTime(),
  returnDepMs: new Date("2027-03-31T16:30:00+09:00").getTime(),
  returnMidMs: new Date("2027-03-31T12:05:00-06:00").getTime(),
  returnDate: new Date("2027-03-31T16:42:00-05:00")
};

function getActiveFlightTracker(now) {
  let iso = now.toISOString();
  let outLegs = FLIGHT_RESERVATION.outbound.filter(x => !x.layover);
  let retLegs = FLIGHT_RESERVATION.return.filter(x => !x.layover);

  for (let i = 0; i < outLegs.length; i++) {
    let leg = outLegs[i];
    if (leg.depIso && leg.arrIso) {
      let winStart = new Date(new Date(leg.depIso).getTime() - 2 * 3600 * 1000).toISOString();
      let winEnd = new Date(new Date(leg.arrIso).getTime() + (i === outLegs.length - 1 ? 3 * 3600 * 1000 : 1 * 3600 * 1000)).toISOString();
      if (iso >= winStart && iso < winEnd) {
        let fNum = leg.flightNumber.replace(/\s*\/\s*.*/, "").trim();
        return {
          flightNum: fNum,
          label: "✈️ Track " + fNum.replace(/\s+/g, ""),
          flightaware: leg.flightAwareUrl,
          google: "https://www.google.com/search?q=" + encodeURIComponent(fNum + " flight status")
        };
      }
    }
  }

  for (let i = 0; i < retLegs.length; i++) {
    let leg = retLegs[i];
    if (leg.depIso && leg.arrIso) {
      let winStart = new Date(new Date(leg.depIso).getTime() - 2 * 3600 * 1000).toISOString();
      let winEnd = new Date(new Date(leg.arrIso).getTime() + 2 * 3600 * 1000).toISOString();
      if (iso >= winStart && iso < winEnd) {
        let fNum = leg.flightNumber.replace(/\s*\/\s*.*/, "").trim();
        return {
          flightNum: fNum,
          label: "✈️ Track " + fNum.replace(/\s+/g, ""),
          flightaware: leg.flightAwareUrl,
          google: "https://www.google.com/search?q=" + encodeURIComponent(fNum + " flight status")
        };
      }
    }
  }

  let flagship = outLegs[outLegs.length - 1] || { flightNumber: "NH 113", flightAwareUrl: "https://www.flightaware.com/live/flight/ANA113" };
  return {
    flightNum: flagship.flightNumber,
    label: "✈️ Flight Tracker",
    flightaware: flagship.flightAwareUrl,
    google: "https://www.google.com/search?q=" + encodeURIComponent(flagship.flightNumber + " flight status")
  };
}

function getFlightUrl(now) {
  let tracker = getActiveFlightTracker(now);
  if (FLIGHT_TRACKER_MODE === "google") return tracker.google;
  return tracker.flightaware;
}

// -------------------------------------------------------------
// DYNAMIC JST RESOLVER (JOSH STANDARD TIME -> JAPAN STANDARD TIME)
// -------------------------------------------------------------
function getJoshTimeZone(now) {
  let t = now.getTime();
  let tOutboundDep = LIVE_TRIP_TIMES.outboundDepMs;
  let tOutboundMid = LIVE_TRIP_TIMES.outboundMidMs;
  let tJapanArrival = LIVE_TRIP_TIMES.japanArrivalMs;
  let tReturnDep = LIVE_TRIP_TIMES.returnDepMs;
  let tReturnMid = LIVE_TRIP_TIMES.returnMidMs;
  let tHomeArrival = LIVE_TRIP_TIMES.returnDate.getTime();

  if (t < tOutboundDep) {
    // Pre-trip: Little Rock, AR
    return {
      timeZone: 'America/Chicago',
      label: "JOSH'S TIME",
      webTitle: "Josh's Time (Central)",
      webSub: 'Little Rock, Arkansas',
      isJapan: false,
      status: 'pre-trip'
    };
  } else if (t < tOutboundMid) {
    // Flight Leg 1 / early Pacific transit
    return {
      timeZone: 'America/Chicago',
      label: "JOSH'S TIME",
      webTitle: "Josh's Time (In Flight)",
      webSub: 'On the way to Japan',
      isJapan: false,
      status: 'flight-outbound'
    };
  } else if (t < tReturnDep) {
    // In Japan! (Crossed Pacific / Tokyo / Kyoto / Osaka)
    return {
      timeZone: 'Asia/Tokyo',
      label: "JOSH'S TIME",
      webTitle: "Josh's Time (Japan)",
      webSub: 'Japan Time (14 hrs ahead)',
      isJapan: true,
      status: 'japan'
    };
  } else if (t < tReturnMid) {
    // Return flight early transpacific transit
    return {
      timeZone: 'Asia/Tokyo',
      label: "JOSH'S TIME",
      webTitle: "Josh's Time (In Flight)",
      webSub: 'Flying home to Arkansas',
      isJapan: false,
      status: 'flight-return'
    };
  } else {
    // Return to US airspace / Little Rock Home
    return {
      timeZone: 'America/Chicago',
      label: "JOSH'S TIME",
      webTitle: "Josh's Time (Central)",
      webSub: 'Little Rock, Arkansas (Safely Home)',
      isJapan: false,
      status: 'home'
    };
  }
}


// -------------------------------------------------------------
// VERIFIED MASTER FLIGHT DATA (100% ACCURATE FROM RESERVATION)
// -------------------------------------------------------------
const FLIGHT_RESERVATION = {
  passenger: "JOSHUADANIEL WISE",
  confirmation: "NX2F8R",
  eTicket: "0162161409896",
  airline: "United Airlines & All Nippon Airways (ANA)",
  outbound: [
    {
      flightNumber: "UA 4458",
      airline: "United Airlines (GoJet)",
      aircraft: "Bombardier CRJ550",
      depCode: "LIT",
      depCity: "Little Rock, AR",
      depTime: "Sun, Mar 21 @ 7:00 AM CDT",
      depIso: "2027-03-21T07:00:00-05:00",
      arrCode: "IAH",
      arrCity: "Houston, TX",
      arrTime: "Sun, Mar 21 @ 8:44 AM CDT",
      arrIso: "2027-03-21T08:44:00-05:00",
      duration: "1h 44m",
      flightAwareUrl: "https://www.flightaware.com/live/flight/UAL4458",
      notes: "Morning departure from Little Rock. Bags checked through to Tokyo."
    },
    {
      layover: true,
      city: "Houston (IAH)",
      duration: "2h 26m layover",
      notes: "Terminal transfer at IAH to International Terminal for ANA boarding."
    },
    {
      flightNumber: "NH 113 / UA 7937",
      airline: "All Nippon Airways (ANA) / UA 7937",
      aircraft: "Boeing 787-9 Dreamliner",
      depCode: "IAH",
      depCity: "Houston, TX",
      depTime: "Sun, Mar 21 @ 11:10 AM CDT",
      depIso: "2027-03-21T11:10:00-05:00",
      arrCode: "HND",
      arrCity: "Tokyo Haneda (Terminal 3)",
      arrTime: "Mon, Mar 22 @ 3:25 PM JST",
      arrIso: "2027-03-22T15:25:00+09:00",
      duration: "14h 15m",
      flightAwareUrl: "https://www.flightaware.com/live/flight/ANA113",
      notes: "Transpacific flight crossing International Date Line. Lands Tokyo Monday afternoon."
    }
  ],
  return: [
    {
      flightNumber: "UA 142",
      airline: "United Airlines",
      aircraft: "Boeing 787-9 Dreamliner",
      depCode: "NRT",
      depCity: "Tokyo Narita",
      depTime: "Wed, Mar 31 @ 4:30 PM JST",
      depIso: "2027-03-31T16:30:00+09:00",
      arrCode: "DEN",
      arrCity: "Denver, CO",
      arrTime: "Wed, Mar 31 @ 12:05 PM MDT",
      arrIso: "2027-03-31T12:05:00-06:00",
      duration: "10h 35m",
      flightAwareUrl: "https://www.flightaware.com/live/flight/UAL142",
      notes: "Flight home across the Pacific (Seat 31A). Gains back hours due to time zone difference."
    },
    {
      layover: true,
      city: "Denver (DEN)",
      duration: "1h 25m layover",
      notes: "US Customs & Immigration clearance at DEN, then domestic gate transfer."
    },
    {
      flightNumber: "UA 5760",
      airline: "United Airlines (SkyWest)",
      aircraft: "Embraer E175",
      depCode: "DEN",
      depCity: "Denver, CO",
      depTime: "Wed, Mar 31 @ 1:30 PM MDT",
      depIso: "2027-03-31T13:30:00-06:00",
      arrCode: "LIT",
      arrCity: "Little Rock, AR",
      arrTime: "Wed, Mar 31 @ 4:42 PM CDT",
      arrIso: "2027-03-31T16:42:00-05:00",
      duration: "2h 12m",
      flightAwareUrl: "https://www.flightaware.com/live/flight/SKW5760",
      notes: "Final connecting flight arriving safely home in Little Rock."
    }
  ]
};

// -------------------------------------------------------------
// VERIFIED ITINERARY & BASECAMPS (HOTELS & ACTIVITIES)
// Verified itinerary & basecamps (Premier Hotel Cabin for Mar 22 buffer, Hotel Groove for Mar 23-26 tour)
// -------------------------------------------------------------
const TRIP_SCHEDULE = {
  "2027-03-21": {
    city: "In Flight ✈",
    region: "En Route to Tokyo",
    mapQuery: "Haneda Airport, Tokyo",
    statusSummary: "Josh is traveling! En route from Little Rock (LIT) to Houston (IAH) and crossing the Pacific on ANA NH113 to Tokyo.",
    mediumSummary: "Traveling LIT to Houston, then boarding ANA NH113 to Tokyo across the Pacific.",
    todaysFocus: "14-hour flight across the Pacific Ocean. Landing in Tokyo tomorrow afternoon.",
    hotel: {
      name: "In Flight (ANA NH113)",
      address: "Transpacific Air Corridor",
      addressJa: "太平洋上空",
      phone: "N/A"
    }
  },
  "2027-03-22": {
    city: "Tokyo",
    region: "Shinjuku (Arrival Night)",
    mapQuery: "Premier Hotel -CABIN- Shinjuku",
    statusSummary: "Josh landed at Tokyo Haneda Airport (3:25 PM JST)! Headed to Premier Hotel -CABIN- Shinjuku in Kabukicho to check in, unpack, explore local Shinjuku, and rest up.",
    mediumSummary: "Landed at Tokyo Haneda! Heading to Premier Hotel Cabin to check in & rest.",
    todaysFocus: "Haneda arrival transit, digital Suica activation, dinner in Kabukicho, and settling into Premier Hotel Cabin.",
    hotel: {
      name: "Premier Hotel -CABIN- Shinjuku",
      fullName: "Premier Hotel -CABIN- Shinjuku",
      address: "2-40-3 Kabukicho, Shinjuku City, Tokyo 160-0021",
      addressJa: "東京都新宿区歌舞伎町2-40-3",
      phone: "+81 3-3205-6300"
    }
  },
  "2027-03-23": {
    city: "Tokyo",
    region: "Kabukicho & Shinjuku",
    mapQuery: "Hotel Groove Shinjuku",
    statusSummary: "Josh checked out of Premier Hotel Cabin and transferred 300m south to Hotel Groove Shinjuku in Tokyu Kabukicho Tower! Exploring Shinjuku Gyoen National Garden before tour orientation.",
    mediumSummary: "Transferred to Hotel Groove Kabukicho. Garden walk & tour orientation.",
    todaysFocus: "Morning checkout from Premier Hotel Cabin, Shinjuku Gyoen gardens, transfer to Hotel Groove Shinjuku (check-in 3:00 PM).",
    hotel: {
      name: "Hotel Groove Shinjuku (Tokyu Kabukicho Tower)",
      fullName: "Hotel Groove Shinjuku (Tokyu Kabukicho Tower)",
      address: "1-29-1 Kabukicho, Shinjuku City, Tokyo 160-0021",
      addressJa: "東京都新宿区歌舞伎町1-29-1 東急歌舞伎町タワー",
      phone: "+81 3-6233-8888"
    }
  },
  "2027-03-24": {
    city: "Tokyo & Mt. Fuji",
    region: "Fuji-Hakone-Izu",
    mapQuery: "Hakone Ropeway, Japan",
    statusSummary: "SideQuests Day 1! Josh is on an all-day excursion to Mt. Fuji, Chureito Pagoda, and the Hakone Ropeway, followed by the group Welcome Dinner.",
    mediumSummary: "All-day Mt. Fuji & Hakone Ropeway excursion, followed by Welcome Dinner.",
    todaysFocus: "Mt. Fuji vista, volcanic Hakone valley, Open-Air Museum, 7:30 PM Welcome Dinner.",
    hotel: {
      name: "Hotel Groove Shinjuku",
      address: "1-29-1 Kabukicho, Shinjuku City, Tokyo",
      addressJa: "東京都新宿区歌舞伎町1-29-1",
      phone: "+81 3-6233-8888"
    }
  },
  "2027-03-25": {
    city: "Tokyo",
    region: "Tsukiji, Asakusa & Harajuku",
    mapQuery: "Senso-ji, Asakusa, Tokyo",
    statusSummary: "SideQuests Day 2! Josh has sushi-making class at Tsukiji, visiting Senso-ji Temple in Asakusa, Shibuya Crossing, and an evening Ni-chome tour.",
    mediumSummary: "Tsukiji sushi class, Senso-ji Temple, Shibuya Crossing & Ni-chome tour.",
    todaysFocus: "Tsukiji Market sushi lunch, Tokyo's oldest temple (Senso-ji), Harajuku fashion, evening cultural walking tour.",
    hotel: {
      name: "Hotel Groove Shinjuku",
      address: "1-29-1 Kabukicho, Shinjuku City, Tokyo",
      addressJa: "東京都新宿区歌舞伎町1-29-1",
      phone: "+81 3-6233-8888"
    }
  },
  "2027-03-26": {
    city: "Kyoto",
    region: "Higashiyama District",
    mapQuery: "Solaria Nishitetsu Hotel Kyoto Premier",
    statusSummary: "Josh took the 185 mph Nozomi Bullet Train to Kyoto! This afternoon he is exploring the historic wooden streets of Higashiyama and Nishiki Market.",
    mediumSummary: "Nozomi Bullet Train to Kyoto! Exploring historic Higashiyama & markets.",
    todaysFocus: "Shinkansen bullet train transit, 1,350-year-old Yasaka Shrine, Nishiki Food Market.",
    hotel: {
      name: "Solaria Nishitetsu Hotel Kyoto Premier",
      address: "509 Kamiosakacho, Nakagyo Ward, Kyoto 604-8001",
      addressJa: "京都府京都市中京区上大阪町509",
      phone: "+81 75-708-5757"
    }
  },
  "2027-03-27": {
    city: "Kyoto",
    region: "Arashiyama & Kiyomizu",
    mapQuery: "Arashiyama Bamboo Grove, Kyoto",
    statusSummary: "SideQuests Day 4! Josh is walking through the Arashiyama Bamboo Grove, doing an authentic kimono tea ceremony, and visiting Kiyomizu-dera Temple.",
    mediumSummary: "Arashiyama Bamboo Grove, kimono tea ceremony, and Kiyomizu-dera Temple.",
    todaysFocus: "Arashiyama Bamboo Grove, Tenryu-ji Zen temple, kimono dressing & chanoyu tea ceremony, Kiyomizudera stage.",
    hotel: {
      name: "Solaria Nishitetsu Hotel Kyoto Premier",
      address: "509 Kamiosakacho, Nakagyo Ward, Kyoto",
      addressJa: "京都府京都市中京区上大阪町509",
      phone: "+81 75-708-5757"
    }
  },
  "2027-03-28": {
    city: "Nara & Osaka",
    region: "Nara Park & Dotonbori",
    mapQuery: "Dotonbori, Osaka",
    statusSummary: "Josh visited the bowing deer of Nara and the giant Bronze Buddha at Todaiji, and has now arrived in Osaka under the famous neon lights of Dotonbori!",
    mediumSummary: "Bowing deer of Nara, giant Bronze Buddha, and neon Dotonbori in Osaka.",
    todaysFocus: "Sacred bowing sika deer in Nara, 15m Great Buddha, Osaka Castle, neon Dotonbori street food.",
    hotel: {
      name: "voco Osaka Central (IHG)",
      address: "1-7-1 Kyomachibori, Nishi Ward, Osaka 550-0003",
      addressJa: "大阪府大阪市中央区京町堀1-7-1",
      phone: "+81 6-6445-1100"
    }
  },
  "2027-03-29": {
    city: "Osaka",
    region: "Shinsekai & Namba",
    mapQuery: "voco Osaka Central",
    statusSummary: "SideQuests Day 6! Free daytime in Osaka exploring Kuromon Market, followed by a 4 PM retro Shinsekai tour and the official 6 PM Farewell Dinner.",
    mediumSummary: "Exploring Kuromon Market, retro Shinsekai district & Farewell Dinner.",
    todaysFocus: "Free exploration in Osaka, Tsutenkaku Tower & kushikatsu, tour grand finale Farewell Dinner.",
    hotel: {
      name: "voco Osaka Central (IHG)",
      address: "1-7-1 Kyomachibori, Nishi Ward, Osaka",
      addressJa: "大阪府大阪市中央区京町堀1-7-1",
      phone: "+81 6-6445-1100"
    }
  },
  "2027-03-30": {
    city: "Osaka",
    region: "Universal Studios Japan",
    mapQuery: "Universal Studios Japan, Osaka",
    statusSummary: "Core tour concluded! Josh joined tour host Peter for a bonus day trip to Universal Studios Japan (Super Nintendo World & Donkey Kong Country)!",
    mediumSummary: "Universal Studios Japan bonus day: Super Nintendo World & Donkey Kong!",
    todaysFocus: "Mario Kart, Donkey Kong Country, Super Nintendo World, post-trip night at voco Osaka.",
    hotel: {
      name: "voco Osaka Central (IHG)",
      address: "1-7-1 Kyomachibori, Nishi Ward, Osaka",
      addressJa: "大阪府大阪市中央区京町堀1-7-1",
      phone: "+81 6-6445-1100"
    }
  },
  "2027-03-31": {
    city: "Osaka ➔ Tokyo ➔ USA",
    region: "Journey Home ✈",
    mapQuery: "Narita International Airport, Tokyo",
    statusSummary: "Josh is heading home today! 9:15 AM Nozomi to Shinagawa & Narita Express (N'EX) to NRT Terminal 1, flight UA142 to Denver (DEN), and connecting back home to Little Rock (LIT)!",
    mediumSummary: "9:15 AM Nozomi to Shinagawa, N'EX to NRT, UA142 to Denver, and home!",
    todaysFocus: "9:15 AM Nozomi to Shinagawa, N'EX to NRT, 4:30 PM UA142 to Denver, landing Little Rock at 4:42 PM CDT.",
    hotel: {
      name: "Home Sweet Home (USA)",
      address: "Little Rock, AR",
      addressJa: "アメリカ合衆国 アーカンソー州リトルロック",
      phone: "N/A"
    }
  }
};

// -------------------------------------------------------------
// RETRO 8-BIT PIXEL JOSH SPRITE GENERATOR (OFFLINE RETINA CANVAS)
// -------------------------------------------------------------
const PIXEL_PALETTE = {
  'H': '#784728', // hair base (warm golden-brown from photo)
  'h': '#553018', // fade sides (neatly tapered)
  'F': '#9b643c', // hair highlight
  'S': '#fde2b6', // skin tone (fair warm)
  's': '#ebb991', // nose / wireframe bridge
  'G': '#d97706', // gold wireframe aviator glasses
  'E': '#1e293b', // eyes (pupils)
  'B': '#58361e', // trimmed beard & mustache (from photo)
  'W': '#ffffff', // bright smile / white teeth
  'T': '#9ca3af', // athletic crew-neck gray tee (from photo)
  't': '#6b7280', // t-shirt shadow / folds
  'P': '#1e293b', // dark athletic joggers
  'K': '#0f172a', // black watch on wrist / shoes
  'O': '#b45309', // leather adventure backpack
  'Y': '#facc15', // gold checklist / passport
  'C': '#38bdf8', // coffee mug / blanket cyan
  'M': '#64748b', // bed frame
  'Z': '#c084fc', // purple Zzz
  'R': '#ef4444', // red ramen bowl
  'V': '#e2e8f0', // steam / fluffy clouds
  'F_CL': '#e2e8f0' // fluffy clouds alias
};

const PIXEL_MATRICES = {
  // Pre-Trip Mode: Josh with athletic gray tee, gold wireframe glasses, neat beard, watch & backpack!
  preparing: [
    ".....HHHHHH.....",
    "....FHHHHHHF....",
    "...hHSSSSSSHh...",
    "...hGEGsGEGh....",
    "...hSGsSSGSh....",
    "...hBBWWBBBh....",
    "....hBBBBBh.....",
    "..OOTTTTTTTT....",
    "..OOTTTTTTTT.YY.",
    "..OOTTTTTTTT.YY.",
    "..K.TTTTTTTT....",
    ".....PPPPPP.....",
    ".....PPPPPP.....",
    "....PPP..PPP....",
    "....PP....PP....",
    "...KKK....KKK..."
  ],

  // Trip Mode: Night sleep
  sleep: [
    "................",
    "............ZZ..",
    "...........Z....",
    "..........ZZ....",
    ".....HHHHHH.....",
    "....FHHHHHHF....",
    "...hGEGsGEGh....",
    "...hBBWWBBBh....",
    ".CCCCCCCCCCCCCC.",
    ".CCCCCCCCCCCCCC.",
    ".CCCCCCCCCCCCCC.",
    ".CCCCCCCCCCCCCC.",
    ".CCCCCCCCCCCCCC.",
    ".MMMMMMMMMMMMMM.",
    ".MM..........MM.",
    "................"
  ],

  // Trip Mode: Morning coffee prep
  morning: [
    ".....HHHHHH.....",
    "....FHHHHHHF....",
    "...hHSSSSSSHh...",
    "...hGEGsGEGh....",
    "...hSGsSSGSh....",
    "...hBBWWBBBh....",
    "....hBBBBBh.....",
    "....TTTTTTTT.VV.",
    "...TTTTTTTTC.V..",
    "...TTTTTTTTC....",
    "..K.TTTTTTTTCC..",
    ".....PPPPPP.....",
    ".....PPPPPP.....",
    "....PPP..PPP....",
    "....PP....PP....",
    "...KKK....KKK..."
  ],

  // Trip Mode: Daytime active questing
  explore: [
    ".....HHHHHH.....",
    "....FHHHHHHF....",
    "...hHSSSSSSHh...",
    "...hGEGsGEGh....",
    "...hSGsSSGSh....",
    "...hBBWWBBBh....",
    "....hBBBBBh.....",
    "..OOTTTTTTTT....",
    "..OOTTTTTTTT....",
    "..OOTTTTTTTT....",
    "..K.TTTTTTTT....",
    ".....PPPPPP.....",
    ".....PPPPPP.....",
    "....PPP..PPP....",
    "....PP....PP....",
    "...KKK....KKK..."
  ],

  // Trip Mode: Evening dinner & ramen
  dining: [
    ".....HHHHHH.....",
    "....FHHHHHHF....",
    "...hHSSSSSSHh...",
    "...hGEGsGEGh....",
    "...hSGsSSGSh....",
    "...hBBWWBBBh....",
    "....hBBBBBh.....",
    "....TTTTTTTT.VV.",
    "...TTTTTTTT.V.V.",
    "...TTTTTTTT..YY.",
    "..KRRRRRRRR.....",
    "....RRRRRR......",
    ".....PPPPPP.....",
    ".....PPPPPP.....",
    "....PPP..PPP....",
    "...KKK....KKK..."
  ],

  // Trip Mode: In flight
  flight: [
    "................",
    "..........WW....",
    ".........WWW....",
    "........WWWW....",
    "....WWWWWWWWWW..",
    "...WWWWWEWWWWW..",
    "..WWWWWWWWWWWWW.",
    ".WWWWWWWWWWWWWWW",
    "..WWWWWWWWWWWWW.",
    "...WWWWWWWWWWW..",
    "....WWWWWWWWWW..",
    "........WWWW....",
    ".........WWW....",
    "..........WW....",
    ".VVVV......VVVV.",
    "VVVVVVVV..VVVVVV"
  ],

  // Post-Trip Mode: Safely Home
  home: [
    ".....HHHHHH.....",
    "....FHHHHHHF....",
    "...hHSSSSSSHh...",
    "...hGEGsGEGh....",
    "...hSGsSSGSh....",
    "...hBBWWBBBh....",
    "....hBBBBBh.....",
    "....TTTTTTTT....",
    "...WTTTTTTTTW...",
    "...WTTTTTTTTW...",
    "..K.TTTTTTTT....",
    ".....PPPPPP.....",
    ".....PPPPPP.....",
    "....PPP..PPP....",
    "....PP....PP....",
    "...KKK....KKK..."
  ]
};

function createPixelJoshImage(stateKey) {
  let matrix = PIXEL_MATRICES[stateKey] || PIXEL_MATRICES.preparing;
  let scale = 2; // 16x16 matrix drawn into a sharp 32x32 retina image
  let ctx = new DrawContext();
  ctx.size = new Size(16 * scale, 16 * scale);
  ctx.opaque = false;

  for (let r = 0; r < matrix.length; r++) {
    let row = matrix[r];
    for (let c = 0; c < row.length; c++) {
      let ch = row[c];
      let hex = PIXEL_PALETTE[ch];
      if (hex) {
        ctx.setFillColor(new Color(hex));
        ctx.fillRect(new Rect(c * scale, r * scale, scale, scale));
      }
    }
  }
  return ctx.getImage();
}

// -------------------------------------------------------------
// SCRIPT NAME & RELIABLE ACTION URL GENERATOR
// Explicit query parameter format guarantees parameter delivery across iOS 16, 17 & 18
// -------------------------------------------------------------
function getScriptCurrentName() {
  try {
    if (typeof Script.name === "function") {
      let n = Script.name();
      if (n && n.trim().length > 0) return n.trim();
    }
  } catch(e) {}
  return "JapanFamilyTrackerWidget";
}

function getActionUrl(action) {
  try {
    let name = (typeof Script.name === "function") ? Script.name() : getScriptName();
    return "scriptable:///run?scriptName=" + encodeURIComponent(name) + "&action=" + encodeURIComponent(action);
  } catch(e) {
    return "scriptable:///run?scriptName=JapanFamilyTrackerWidget&action=" + encodeURIComponent(action);
  }
}

// -------------------------------------------------------------
// MULTI-LAYER ACTION EXTRACTOR
// Resilient against iOS deep link sandboxing changes & varied URL formats
// -------------------------------------------------------------
function extractAction() {
  if (typeof args !== "undefined" && args) {
    // 1. Standard query parameters (?action=emergency or &action=emergency)
    if (args.queryParameters) {
      if (args.queryParameters.action) return String(args.queryParameters.action).toLowerCase().trim();
      for (let k of Object.keys(args.queryParameters)) {
        let kl = k.toLowerCase().trim();
        let vl = String(args.queryParameters[k]).toLowerCase().trim();
        if (kl === "embassy" || vl === "embassy" || kl === "emergency" || vl === "emergency") return "embassy";
        if (kl === "hotel" || vl === "hotel") return "hotel";
        if (kl === "timeline" || vl === "timeline" || kl === "itinerary" || vl === "itinerary") return "timeline";
        if (kl === "flights" || vl === "flights") return "flights";
      }
    }
    // 2. Widget parameter (Configured in iOS Home Screen Edit Widget menu)
    if (args.widgetParameter && typeof args.widgetParameter === "string") {
      let wp = args.widgetParameter.toLowerCase().trim();
      if (wp.includes("embas") || wp.includes("emerg")) return "embassy";
      if (wp.includes("hotel")) return "hotel";
      if (wp.includes("time") || wp.includes("itin")) return "timeline";
      if (wp.includes("flight")) return "flights";
    }
    // 3. Raw URL deep-link array (Captures full URL string if queryParameters was omitted by iOS)
    if (args.urls && args.urls.length > 0) {
      let u = decodeURIComponent(String(args.urls[0])).toLowerCase();
      if (u.includes("action=embassy") || u.includes("embassy") || u.includes("action=emergency") || u.includes("emergency")) return "embassy";
      if (u.includes("action=hotel") || u.includes("hotel")) return "hotel";
      if (u.includes("action=timeline") || u.includes("timeline")) return "timeline";
      if (u.includes("action=flights") || u.includes("flights")) return "flights";
    }
    // 4. Plain texts array
    if (args.plainTexts && args.plainTexts.length > 0) {
      let pt = String(args.plainTexts[0]).toLowerCase();
      if (pt.includes("embas") || pt.includes("emerg")) return "embassy";
      if (pt.includes("hotel")) return "hotel";
      if (pt.includes("timeline")) return "timeline";
      if (pt.includes("flight")) return "flights";
    }
  }
  return "";
}

// -------------------------------------------------------------
// APP ROUTING (WIDGET vs DIRECT ACTION MODAL SHEETS)
// -------------------------------------------------------------
let action = extractAction();

if (config.runsInWidget) {
  let family = config.widgetFamily || "medium";
  let w = await makeWidget(family);
  Script.setWidget(w);
  Script.complete();
} else if (action === "embassy" || action === "emergency") {
  await showEmbassySheet();
  Script.complete();
} else if (action === "hotel") {
  let [info, assets] = await Promise.all([loadCurrentStatus(), loadMateriaAssets()]);
  let icons = assets.images || {};
  await showHotelSheet(info);
  Script.complete();
} else if (action === "timeline" || action === "itinerary" || action === "status") {
  await showTimelineSheet();
  Script.complete();
} else if (action === "flights") {
  await showFlightsSheet();
  Script.complete();
} else if (action === "url" || action === "dashboard" || action === "web") {
  Safari.open(WEB_DASHBOARD_URL);
  Script.complete();
} else {
  // If run directly inside Scriptable app without an action (e.g. pressing Play in editor)
  let menu = new Alert();
  menu.title = "Where's Josh? • Japan Tracker";
  menu.message = "What would you like to view?";
  menu.addAction("🌐 Open Full Web Page");
  menu.addAction("📅 Day-by-Day Japan Schedule");
  menu.addAction("🏨 Current Hotel & Address");
  menu.addAction("🇺🇸 U.S. Embassy Phone Number");
  menu.addAction("✈️ Flights & Live Flight Status");
  menu.addAction("📱 Preview Medium Widget");
  menu.addAction("📱 Preview Large Widget");
  menu.addCancelAction("Cancel");
  let res = await menu.presentAlert();
  if (res === 0) {
    Safari.open(WEB_DASHBOARD_URL);
  } else if (res === 1) {
    await showTimelineSheet();
  } else if (res === 2) {
    let [info, assets] = await Promise.all([loadCurrentStatus(), loadMateriaAssets()]);
  let icons = assets.images || {};
    await showHotelSheet(info);
  } else if (res === 3) {
    await showEmbassySheet();
  } else if (res === 4) {
    await showFlightsSheet();
  } else if (res === 5) {
    let w = await makeWidget("medium");
    await w.presentMedium();
  } else if (res === 6) {
    let w = await makeWidget("large");
    await w.presentLarge();
  }
  Script.complete();
}

// -------------------------------------------------------------
// WIDGET FACE BUILDER (ADAPTIVE MEDIUM & LARGE LAYOUTS)
// -------------------------------------------------------------
async function makeWidget(family = "medium") {
  let w = new ListWidget();
  w.url = WEB_DASHBOARD_URL;
  let now = new Date();
  w.refreshAfterDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0, 5);

  let [info, assets] = await Promise.all([loadCurrentStatus(), loadMateriaAssets()]);
  let icons = assets.images || {};

  // Classic FF7 Materia UI Window Blue Theme
  let bg = new LinearGradient();
  bg.locations = [0, 0.48, 1];
  bg.colors = [new Color("#0052B4"), new Color("#001E6C"), new Color("#02082E")];
  w.backgroundGradient = bg;

  // Dynamic JST & Local Time Resolution (Josh Standard Time vs Japan Standard Time)
  let joshZone = getJoshTimeZone(now);
  let joshTime = new Intl.DateTimeFormat('en-US', { timeZone: joshZone.timeZone, hour: 'numeric', minute: '2-digit' }).format(now);
  let localTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(now);

  // Time in minutes for Josh's current physical location (e.g. Central Time in USA or JST in Japan)
  let joshParts = new Intl.DateTimeFormat('en-US', { timeZone: joshZone.timeZone, hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(now);
  let joshHour = parseInt(joshParts.find(p => p.type === 'hour').value, 10);
  let joshMin = parseInt(joshParts.find(p => p.type === 'minute').value, 10);
  if (joshHour === 24) joshHour = 0;
  let joshTotalMinutes = joshHour * 60 + joshMin;

  let departureDate = LIVE_TRIP_TIMES.departureDate;
  let returnDate = LIVE_TRIP_TIMES.returnDate;
  let diffDays = Math.ceil((departureDate - now) / 86400000);
  let isPreTrip = now < departureDate;
  let isPostTrip = now > returnDate;

  // Pixel Josh Activity Status (Custom Sleep: 8:15 PM / 1215m to 5:00 AM / 300m in Josh's local time)
  let contactStatus;
  if (info.isFlightDay) {
    contactStatus = {
      key: "flight",
      badge: "✈️ IN FLIGHT",
      text: "In the air • Flight mode",
      color: "#60a5fa"
    };
  } else if (joshTotalMinutes >= 1215 || joshTotalMinutes < 300) {
    // 8:15 PM to 5:00 AM: SLEEP MODE (Josh's local time)
    contactStatus = {
      key: "sleep",
      badge: "🛌 SLEEPING",
      text: isPreTrip ? ("Asleep at home • " + diffDays + " days until trip") : "Asleep in Japan (late night)",
      color: "#c084fc"
    };
  } else if (joshTotalMinutes >= 300 && joshTotalMinutes < 510) {
    // 5:00 AM to 8:30 AM: MORNING FUEL (Josh's local time)
    contactStatus = {
      key: "morning",
      badge: "☕ AWAKE EARLY",
      text: isPreTrip ? ("Up early • " + diffDays + " days until trip") : "Morning in Japan • Good time to text",
      color: "#ffd166"
    };
  } else if (isPostTrip) {
    contactStatus = {
      key: "home",
      badge: "🏡 SAFELY HOME",
      text: "Back home safely in Arkansas!",
      color: "#38bdf8"
    };
  } else if (isPreTrip) {
    contactStatus = {
      key: "preparing",
      badge: "🎒 AT HOME",
      text: "At home in Little Rock • " + diffDays + " days left",
      color: "#ffd166"
    };
  } else if (joshTotalMinutes >= 1080 && joshTotalMinutes < 1215) {
    // 6:00 PM to 8:15 PM in Japan: Dinner & wind-down
    contactStatus = {
      key: "dining",
      badge: "🍜 DINNERTIME",
      text: "Evening & dinner in Japan",
      color: "#fb923c"
    };
  } else {
    // Daytime exploration in Japan
    contactStatus = {
      key: "explore",
      badge: "🎒 OUT & ABOUT",
      text: "Awake in Japan • Good time to text",
      color: "#4ade80"
    };
  }

  // Pre-render pixel sprite
  let spriteImg = createPixelJoshImage(contactStatus.key);

  // -------------------------------------------------------------
  // MEDIUM WIDGET LAYOUT (~360 x 169 pt) - TWO-COLUMN SPLIT (BREATHABLE & BALANCED)
  // -------------------------------------------------------------
  if (family !== "large") {
    w.setPadding(13, 14, 13, 14);
    w.url = WEB_DASHBOARD_URL;

    let root = w.addStack();
    root.layoutHorizontally();

    // =========================================================
    // LEFT COLUMN (~42% width)
    // =========================================================
    let left = root.addStack();
    left.layoutVertically();

    // 1. Header (Title + City Tag)
    let titleTxt = left.addText("WHERE'S JOSH? 🇯🇵");
    titleTxt.font = Font.heavySystemFont(9);
    titleTxt.textColor = new Color("#67e8f9");
    titleTxt.minimumScaleFactor = 0.85;

    let cityTxt = left.addText(info.city.toUpperCase());
    cityTxt.font = Font.heavySystemFont(14.5);
    cityTxt.textColor = Color.white();
    cityTxt.lineLimit = 1;
    cityTxt.minimumScaleFactor = 0.85;

    left.addSpacer(7);

    // 2. Pixel Josh Sprite & Status Badge
    let cBar = left.addStack();
    cBar.layoutHorizontally();
    cBar.backgroundColor = new Color("#04154f", 0.92);
    cBar.cornerRadius = 5;
    cBar.borderWidth = 1.5;
    cBar.borderColor = new Color(contactStatus.color, 0.8);
    cBar.setPadding(6, 8, 6, 8);
    cBar.url = getActionUrl("timeline");

    cBar.centerAlignContent();
    let avatar = cBar.addImage(spriteImg);
    avatar.imageSize = new Size(26, 26);
    avatar.cornerRadius = 4;

    cBar.addSpacer(6);

    let cInfo = cBar.addStack();
    cInfo.layoutVertically();

    let cBadge = cInfo.addText(contactStatus.badge);
    cBadge.font = Font.heavySystemFont(8.5);
    cBadge.textColor = new Color(contactStatus.color);
    cBadge.lineLimit = 1;
    cBadge.minimumScaleFactor = 0.8;

    let cNoteText = contactStatus.key === "sleep" ? (isPreTrip ? "Asleep (wakes 5 AM)" : "Late night in Japan") :
      contactStatus.key === "morning" ? (isPreTrip ? "Awake • " + diffDays + "d left" : "Morning in Japan") :
      contactStatus.key === "flight" ? "In the air" :
      isPreTrip ? (diffDays + " days until trip") :
      (contactStatus.key === "dining" ? "Evening in Japan" : "Awake in Japan");
    let cNote = cInfo.addText(cNoteText);
    cNote.font = Font.mediumSystemFont(8);
    cNote.textColor = new Color("#dce8ff");
    cNote.lineLimit = 1;
    cNote.minimumScaleFactor = 0.8;

    left.addSpacer(7);

    // 3. Compact Dual Clocks (Josh JST vs Local Time)
    let clockBox = left.addStack();
    clockBox.layoutVertically();
    clockBox.backgroundColor = new Color("#03103d", 0.9);
    clockBox.cornerRadius = 5;
    clockBox.borderWidth = 1.25;
    clockBox.borderColor = new Color("#d6e4ff", 0.65);
    clockBox.setPadding(6, 8, 6, 8);

    let jstRow = clockBox.addStack();
    jstRow.layoutHorizontally();
    let jstLbl = jstRow.addText(joshZone.label);
    jstLbl.font = Font.boldSystemFont(8);
    jstLbl.textColor = new Color("#67e8f9");
    jstRow.addSpacer();
    let jstVal = jstRow.addText(joshTime);
    jstVal.font = Font.boldSystemFont(9.5);
    jstVal.textColor = new Color("#ffe066");

    clockBox.addSpacer(3);

    let locRow = clockBox.addStack();
    locRow.layoutHorizontally();
    let locLbl = locRow.addText("YOUR TIME");
    locLbl.font = Font.mediumSystemFont(7.5);
    locLbl.textColor = new Color("#9eb8e8");
    locRow.addSpacer();
    let locVal = locRow.addText(localTime);
    locVal.font = Font.mediumSystemFont(8.5);
    locVal.textColor = new Color("#ffffff");

    // =========================================================
    // DIVIDER GUTTER
    // =========================================================
    root.addSpacer(10);

    // =========================================================
    // RIGHT COLUMN (~58% width)
    // =========================================================
    let right = root.addStack();
    right.layoutVertically();

    // 1. Status & Itinerary Focus Card (Tap opens Full Timeline sheet)
    let fCard = right.addStack();
    fCard.layoutVertically();
    fCard.backgroundColor = new Color("#041654", 0.9);
    fCard.cornerRadius = 5;
    fCard.borderWidth = 1.5;
    fCard.borderColor = new Color("#d6e4ff", 0.78);
    fCard.setPadding(7, 10, 7, 10);
    fCard.url = getActionUrl("timeline");

    let fHeader = fCard.addStack();
    fHeader.layoutHorizontally();
    fHeader.centerAlignContent();
    fHeader.url = getActionUrl("timeline");
    if (icons.magic) {
      let fOrb = fHeader.addImage(icons.magic);
      fOrb.imageSize = new Size(11, 11);
      fHeader.addSpacer(4);
    }
    let fHeadTxt = fHeader.addText(icons.magic ? "TODAY'S PLAN" : "📍 TODAY'S PLAN");
    fHeadTxt.font = Font.heavySystemFont(8.5);
    fHeadTxt.textColor = new Color("#67e8f9");
    fHeadTxt.url = getActionUrl("timeline");

    fHeader.addSpacer();

    let fTap = fHeader.addText("All Days ↗");
    fTap.font = Font.boldSystemFont(8.5);
    fTap.textColor = new Color("#ffe066");
    fTap.url = getActionUrl("timeline");

    fCard.addSpacer(3);

    let fBlurb = fCard.addText(info.mediumSummary || info.statusSummary);
    fBlurb.font = Font.mediumSystemFont(10);
    fBlurb.textColor = Color.white();
    fBlurb.lineLimit = 3;
    fBlurb.minimumScaleFactor = 0.8;
    fBlurb.url = getActionUrl("timeline");

    right.addSpacer(7);

    // 2. Combined Hotel Basecamp Card & Button (Directly opens Hotel Card Sheet)
    let isHome = (info.hotel.phone === "N/A" || info.hotel.name.includes("Little Rock"));
    let hBox = right.addStack();
    hBox.layoutHorizontally();
    hBox.backgroundColor = new Color("#03103d", 0.92);
    hBox.cornerRadius = 5;
    hBox.borderWidth = 1.5;
    hBox.borderColor = new Color("#ffe066", 0.65);
    hBox.setPadding(6, 9, 6, 9);
    hBox.url = getActionUrl("hotel");

    let hIcon = hBox.addText(isHome ? "🏡 " : "🏨 ");
    hIcon.font = Font.systemFont(9);

    let hInfo = hBox.addStack();
    hInfo.layoutVertically();
    hInfo.url = getActionUrl("hotel");

    let hLabel = hInfo.addText(isHome ? "AT HOME IN" : "CURRENT HOTEL");
    hLabel.font = Font.heavySystemFont(7.5);
    hLabel.textColor = new Color("#ffe066");
    hLabel.url = getActionUrl("hotel");

    let hName = hInfo.addText(info.hotel.name);
    hName.font = Font.boldSystemFont(9);
    hName.textColor = Color.white();
    hName.lineLimit = 1;
    hName.minimumScaleFactor = 0.75;
    hName.url = getActionUrl("hotel");

    hBox.addSpacer();

    let hBtn = hBox.addStack();
    hBtn.backgroundColor = new Color("#003d99");
    hBtn.borderWidth = 1;
    hBtn.borderColor = new Color("#d6e4ff", 0.65);
    hBtn.cornerRadius = 4;
    hBtn.setPadding(2, 5, 2, 5);
    hBtn.url = getActionUrl("hotel");
    let hBtnTxt = hBtn.addText("↗");
    hBtnTxt.font = Font.boldSystemFont(9);
    hBtnTxt.textColor = new Color("#ffe066");
    hBtnTxt.url = getActionUrl("hotel");

    right.addSpacer(7);

    // 3. Quick Action Buttons Row (Streamlined: U.S. Embassy & Flight Tracker)
    let bRow = right.addStack();
    bRow.layoutHorizontally();

    // 3a. U.S. Embassy Contact (Opens Embassy Info Sheet)
    let btnEmbassy = bRow.addStack();
    btnEmbassy.layoutHorizontally();
    btnEmbassy.centerAlignContent();
    btnEmbassy.backgroundColor = new Color("#003e9e");
    btnEmbassy.borderColor = new Color("#d6e4ff", 0.8);
    btnEmbassy.borderWidth = 1.5;
    btnEmbassy.cornerRadius = 5;
    btnEmbassy.setPadding(5, 5, 5, 5);
    btnEmbassy.url = getActionUrl("embassy");
    btnEmbassy.addSpacer();
    let mEmbassyTxt = btnEmbassy.addText("🇺🇸 Embassy");
    mEmbassyTxt.font = Font.boldSystemFont(8);
    mEmbassyTxt.textColor = new Color("#dce8ff");
    mEmbassyTxt.lineLimit = 1;
    mEmbassyTxt.minimumScaleFactor = 0.65;
    mEmbassyTxt.url = getActionUrl("embassy");
    btnEmbassy.addSpacer();

    bRow.addSpacer(6);

    // 3b. Live Flight Tracker on FlightAware (Opens in default browser)
    let flightTracker = getActiveFlightTracker(now);
    let btnFlights = bRow.addStack();
    btnFlights.layoutHorizontally();
    btnFlights.centerAlignContent();
    btnFlights.backgroundColor = new Color("#003e9e");
    btnFlights.borderWidth = 1.5;
    btnFlights.borderColor = new Color("#d6e4ff", 0.8);
    btnFlights.cornerRadius = 5;
    btnFlights.setPadding(5, 5, 5, 5);
    btnFlights.url = getFlightUrl(now);
    btnFlights.addSpacer();
    let flightBtnLabel = "✈️ Flights";
    let mFlightTxt = btnFlights.addText(flightBtnLabel);
    mFlightTxt.font = Font.boldSystemFont(8);
    mFlightTxt.textColor = new Color("#67e8f9");
    mFlightTxt.lineLimit = 1;
    mFlightTxt.minimumScaleFactor = 0.65;
    mFlightTxt.url = getFlightUrl(now);
    btnFlights.addSpacer();
    return w;
  }
// -------------------------------------------------------------
  // LARGE WIDGET LAYOUT (~360 x 379 pt) - EXPANDED VERTICAL STACK
  // -------------------------------------------------------------
  w.setPadding(13, 16, 12, 16);

  // Row 1: Header + City Badge + Dual Clocks
  let r1 = w.addStack();
  r1.layoutHorizontally();

  let hLeft = r1.addStack();
  hLeft.layoutVertically();
  let titleTxt = hLeft.addText("WHERE'S JOSH? 🇯🇵");
  titleTxt.font = Font.heavySystemFont(11);
  titleTxt.textColor = new Color("#67e8f9");

  let cityTxt = hLeft.addText(info.city.toUpperCase());
  cityTxt.font = Font.heavySystemFont(18);
  cityTxt.textColor = Color.white();

  r1.addSpacer();

  let hRight = r1.addStack();
  hRight.layoutVertically();

  let clockTxt = hRight.addText(joshZone.label + ": " + joshTime);
  clockTxt.font = Font.boldSystemFont(11.5);
  clockTxt.textColor = new Color("#ffe066");
  clockTxt.rightAlignText();

  let homeClock = hRight.addText("YOUR TIME: " + localTime);
  homeClock.font = Font.mediumSystemFont(10);
  homeClock.textColor = new Color("#dce8ff");
  homeClock.rightAlignText();

  w.addSpacer(7);

  // Row 2: Retro 8-Bit Pixel Josh Status Bar
  let cBar = w.addStack();
  cBar.layoutHorizontally();
  cBar.backgroundColor = new Color("#04154f", 0.92);
  cBar.cornerRadius = 5;
  cBar.borderWidth = 1.5;
  cBar.borderColor = new Color(contactStatus.color, 0.8);
  cBar.setPadding(6, 8, 6, 8);
  cBar.url = getActionUrl("timeline");

  let avatar = cBar.addImage(spriteImg);
  avatar.imageSize = new Size(28, 28);
  avatar.cornerRadius = 4;

  cBar.addSpacer(8);

  let cInfo = cBar.addStack();
  cInfo.layoutVertically();

  let cBadge = cInfo.addText(contactStatus.badge);
  cBadge.font = Font.heavySystemFont(10.5);
  cBadge.textColor = new Color(contactStatus.color);

  let cNote = cInfo.addText(contactStatus.text);
  cNote.font = Font.mediumSystemFont(9.5);
  cNote.textColor = new Color("#dce8ff");
  cNote.lineLimit = 1;

  w.addSpacer(8);

  // Row 3: Status & Itinerary Focus Card (Tap opens Full Timeline)
  let fCard = w.addStack();
  fCard.layoutVertically();
  fCard.backgroundColor = new Color("#041654", 0.92);
  fCard.cornerRadius = 6;
  fCard.borderWidth = 1.5;
  fCard.borderColor = new Color("#d6e4ff", 0.82);
  fCard.setPadding(9, 12, 9, 12);
  fCard.url = getActionUrl("timeline");

  let fHeader = fCard.addStack();
  fHeader.layoutHorizontally();
  fHeader.centerAlignContent();
  fHeader.url = getActionUrl("timeline");
  if (icons.magic) {
    let fOrb = fHeader.addImage(icons.magic);
    fOrb.imageSize = new Size(12, 12);
    fHeader.addSpacer(5);
  } else {
    let fIcon = fHeader.addText("📍 ");
    fIcon.font = Font.boldSystemFont(10.5);
  }
  let fHeadTxt = fHeader.addText("WHAT HE'S DOING TODAY");
  fHeadTxt.font = Font.heavySystemFont(9);
  fHeadTxt.textColor = new Color("#67e8f9");
  fHeadTxt.url = getActionUrl("timeline");

  fHeader.addSpacer();

  let fTap = fHeader.addText("All Days ↗");
  fTap.font = Font.boldSystemFont(9);
  fTap.textColor = new Color("#ffe066");
  fTap.url = getActionUrl("timeline");

  fCard.addSpacer(4);

  let fBlurb = fCard.addText(info.statusSummary);
  fBlurb.font = Font.mediumSystemFont(11);
  fBlurb.textColor = Color.white();
  fBlurb.lineLimit = 4;
  fBlurb.minimumScaleFactor = 0.85;
  fBlurb.url = getActionUrl("timeline");

  w.addSpacer(8);

  // Row 4: Hotel Quick Pill (Tap opens Hotel Card)
  let isHomeLrg = (info.hotel.phone === "N/A" || info.hotel.name.includes("Little Rock"));
  let hBox = w.addStack();
  hBox.layoutHorizontally();
  hBox.backgroundColor = new Color("#03103d", 0.92);
  hBox.cornerRadius = 5;
  hBox.borderWidth = 1.5;
  hBox.borderColor = new Color("#ffe066", 0.65);
  hBox.setPadding(7, 10, 7, 10);
  hBox.url = getActionUrl("hotel");

  let hIcon = hBox.addText(isHomeLrg ? "🏡 " : "🏨 ");
  hIcon.font = Font.systemFont(11);

  let hName = hBox.addText(isHomeLrg ? "At Home: Little Rock, AR" : info.hotel.name);
  hName.font = Font.boldSystemFont(11);
  hName.textColor = Color.white();
  hName.lineLimit = 1;
  hName.url = getActionUrl("hotel");

  hBox.addSpacer();

  let hPhone = hBox.addText(isHomeLrg ? "Hotel Info ↗" : "View Hotel ↗");
  hPhone.font = Font.semiboldSystemFont(10);
  hPhone.textColor = new Color("#ffe066");
  hPhone.url = getActionUrl("hotel");

  w.addSpacer(9);

  // Row 5: Action Buttons for Family (U.S. Embassy & Live Flight Status)
  let bRow = w.addStack();
  bRow.layoutHorizontally();

  // 1. U.S. Embassy Contact Page
  let btnEmbassy = bRow.addStack();
  btnEmbassy.backgroundColor = new Color("#003e9e");
  btnEmbassy.borderColor = new Color("#d6e4ff", 0.82);
  btnEmbassy.borderWidth = 1.5;
  btnEmbassy.cornerRadius = 5;
  btnEmbassy.setPadding(7, 12, 7, 12);
  btnEmbassy.url = getActionUrl("embassy");

  let mEmbassyTxt = btnEmbassy.addText("🇺🇸 U.S. Embassy");
  mEmbassyTxt.font = Font.boldSystemFont(10.5);
  mEmbassyTxt.textColor = new Color("#dce8ff");
  mEmbassyTxt.url = getActionUrl("embassy");

  bRow.addSpacer();

  // 2. Direct Live Flight Tracker on FlightAware (Opens in user's default browser)
  let flightTracker = getActiveFlightTracker(now);
  let btnFlights = bRow.addStack();
  btnFlights.backgroundColor = new Color("#003e9e");
  btnFlights.borderWidth = 1.5;
  btnFlights.borderColor = new Color("#d6e4ff", 0.82);
  btnFlights.cornerRadius = 5;
  btnFlights.setPadding(7, 12, 7, 12);
  btnFlights.url = getFlightUrl(now);
  let flightBtnLabel = "✈️ Check Flights";
  let mFlightTxt = btnFlights.addText(flightBtnLabel);
  mFlightTxt.font = Font.boldSystemFont(10.5);
  mFlightTxt.textColor = new Color("#67e8f9");
  mFlightTxt.url = getFlightUrl(now);

  return w;
}

// -------------------------------------------------------------
// DYNAMIC GOOGLE DOC PARSERS (Flights + Itinerary)
// -------------------------------------------------------------
const AIRPORT_META = {
  LIT: { city: "Little Rock, AR", tz: "-05:00", tzLabel: "CDT" },
  IAH: { city: "Houston, TX", tz: "-05:00", tzLabel: "CDT" },
  ORD: { city: "Chicago O'Hare, IL", tz: "-05:00", tzLabel: "CDT" },
  DFW: { city: "Dallas, TX", tz: "-05:00", tzLabel: "CDT" },
  DEN: { city: "Denver, CO", tz: "-06:00", tzLabel: "MDT" },
  LAX: { city: "Los Angeles, CA", tz: "-07:00", tzLabel: "PDT" },
  SFO: { city: "San Francisco, CA", tz: "-07:00", tzLabel: "PDT" },
  SEA: { city: "Seattle, WA", tz: "-07:00", tzLabel: "PDT" },
  HND: { city: "Tokyo Haneda (Terminal 3)", tz: "+09:00", tzLabel: "JST" },
  NRT: { city: "Tokyo Narita", tz: "+09:00", tzLabel: "JST" },
  KIX: { city: "Osaka Kansai", tz: "+09:00", tzLabel: "JST" }
};

function to24hIso(dateStr, timeStr, tzOffset) {
  let m = String(timeStr || "").match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  let min = m[2];
  let ap = m[3].toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  return `${dateStr}T${String(h).padStart(2, "0")}:${min}:00${tzOffset}`;
}

function buildFlightAwareUrl(flightLabel, rawMeta) {
  let nh = (flightLabel + " " + rawMeta).match(/\bNH\s*(\d+)/i);
  if (nh) return `https://www.flightaware.com/live/flight/ANA${nh[1]}`;
  let ua = (flightLabel + " " + rawMeta).match(/\bUA\s*(\d+)/i);
  if (ua) {
    if (/skywest/i.test(rawMeta)) return `https://www.flightaware.com/live/flight/SKW${ua[1]}`;
    return `https://www.flightaware.com/live/flight/UAL${ua[1]}`;
  }
  return "https://www.flightaware.com/";
}

function computeFlightDuration(depIso, arrIso) {
  if (!depIso || !arrIso) return "";
  let ms = new Date(arrIso).getTime() - new Date(depIso).getTime();
  if (isNaN(ms) || ms <= 0) return "";
  let totalMin = Math.round(ms / 60000);
  return `${Math.floor(totalMin / 60)}h ${String(totalMin % 60).padStart(2, "0")}m`;
}

function parseFlightHubFromDoc(rawTxt) {
  if (!rawTxt || typeof rawTxt !== "string") return null;
  let txt = rawTxt.replace(/\\([->])/g, "$1").replace(/\*\*/g, "");
  let secMatch = txt.search(/2\.\s*Flight\s*&/i);
  if (secMatch === -1) return null;
  let rest = txt.substring(secMatch);
  let nextSec = rest.search(/\n\s*3\.\s*Master/i);
  let section = nextSec !== -1 ? rest.substring(0, nextSec) : rest;

  let confMatch = section.match(/Flight\s+Confirmation[^:]*:\s*([^\n]+)/i);
  let confirmation = confMatch ? confMatch[1].trim() : "";
  let unitedConfMatch = confirmation.match(/United:\s*([A-Z0-9]{5,8})/i);
  let unitedConf = unitedConfMatch ? unitedConfMatch[1] : "";

  let etMatch = section.match(/eTicket(?:\s+Number)?[:\s]+([0-9]{10,15})/i);
  let eTicket = etMatch ? etMatch[1] : "";

  function parseLegBlock(blockTxt, baseDateStr) {
    let items = [];
    let lines = blockTxt.split("\n").map(l => l.replace(/^[*\-•\s]+/, "").trim()).filter(Boolean);
    for (let line of lines) {
      let fm = line.match(/^(\d{1,2}:\d{2}\s*[AP]M)\s+([A-Z]{3})\s*(?:->|➔|to)\s*(\d{1,2}:\d{2}\s*[AP]M)\s+([A-Z]{3})(?:\s+on\s+([A-Za-z]+\s+\d{1,2}))?\s*\(([^)]+)\)(.*)$/i);
      if (fm) {
        let depTime = fm[1].replace(/\s+/, " ").toUpperCase();
        let depCode = fm[2].toUpperCase();
        let arrTime = fm[3].replace(/\s+/, " ").toUpperCase();
        let arrCode = fm[4].toUpperCase();
        let arrDateNote = fm[5] ? fm[5].trim() : "";
        let meta = fm[6].trim();
        let trailing = fm[7] || "";

        let metaParts = meta.split(";").map(s => s.trim());
        let carrierPart = metaParts[0] || "";
        let seatPart = metaParts.find(s => /seat/i.test(s)) || "";
        let flightMatches = carrierPart.match(/(?:United\s+UA\d+|ANA\s+NH\d+|UA\s*\d+|NH\s*\d+)/gi) || [];
        let flightNumber = flightMatches.length > 0
          ? flightMatches.map(f => f.replace(/^United\s+/i, "").replace(/^ANA\s+/i, "ANA ").replace(/^(UA|NH)(\d+)/i, "$1 $2")).join(" / ")
          : carrierPart.split(",")[0].trim();

        let depMeta = AIRPORT_META[depCode] || { city: depCode, tz: "-05:00", tzLabel: "" };
        let arrMeta = AIRPORT_META[arrCode] || { city: arrCode, tz: "+09:00", tzLabel: "" };
        let arrDateStr = baseDateStr;
        if (/Mar\s*22/i.test(arrDateNote)) arrDateStr = "2027-03-22";

        let depIso = to24hIso(baseDateStr, depTime, depMeta.tz);
        let arrIso = to24hIso(arrDateStr, arrTime, arrMeta.tz);
        let duration = computeFlightDuration(depIso, arrIso);
        let dayLabel = baseDateStr === "2027-03-21" ? "Sun, Mar 21" : "Wed, Mar 31";
        let arrLabel = (arrDateNote ? arrDateNote : dayLabel) + " @ " + arrTime + (arrMeta.tzLabel ? " " + arrMeta.tzLabel : "");

        items.push({
          flightNumber,
          airline: carrierPart,
          aircraft: (metaParts[1] || carrierPart.replace(/^[^,]+,\s*/, "")).trim(),
          depCode,
          depCity: depMeta.city,
          depTime: `${dayLabel} @ ${depTime}${depMeta.tzLabel ? " " + depMeta.tzLabel : ""}`,
          depIso,
          arrCode,
          arrCity: arrMeta.city,
          arrTime: arrLabel,
          arrIso,
          duration,
          flightAwareUrl: buildFlightAwareUrl(flightNumber, meta),
          notes: seatPart ? `${seatPart}. Synced live from Master Travel Document.` : "Synced live from Master Travel Document."
        });

        let inlineLay = trailing.match(/(\d+h\s*\d+m)\s*layover/i);
        if (inlineLay) {
          items.push({
            layover: true,
            city: `${arrMeta.city} (${arrCode})`,
            duration: `${inlineLay[1]} layover`,
            notes: `Terminal connection at ${arrCode}.`
          });
        }
        continue;
      }

      let lm = line.match(/^(\d+h\s*\d+m)\s+layover\s+(?:at|in)\s+(.+)/i);
      if (lm) {
        items.push({
          layover: true,
          city: lm[2].trim(),
          duration: `${lm[1].trim()} layover`,
          notes: `Terminal connection at ${lm[2].trim()}.`
        });
      }
    }
    return items;
  }

  let depIdx = section.search(/Departure\s+Flight/i);
  let retIdx = section.search(/Return\s+Flight/i);
  let outbound = depIdx !== -1 ? parseLegBlock(section.substring(depIdx, retIdx !== -1 ? retIdx : section.length), "2027-03-21") : [];
  let ret = retIdx !== -1 ? parseLegBlock(section.substring(retIdx), "2027-03-31") : [];
  if (outbound.length === 0 && ret.length === 0) return null;
  return { confirmation, unitedConf, eTicket, outbound, return: ret };
}

function parseDocItinerary(rawText) {
  if (!rawText) return null;
  let text = rawText.replace(/\\([->])/g, "$1").replace(/\*\*/g, "");
  let sec3Start = text.search(/3\.\s*Master\s+Daily\s+Itinerary/i);
  let sec4Start = text.search(/\n\s*4\.\s*Packing/i);
  let itinSection = sec3Start !== -1
    ? text.substring(sec3Start, sec4Start !== -1 && sec4Start > sec3Start ? sec4Start : text.length)
    : text;

  const days = {};
  const dateConfigs = [
    { key: "2027-03-21", regex: /^(?:Sun,\s*)?Mar(?:ch)?\s*21\s*\((.*?)\):?/i, city: "Tokyo" },
    { key: "2027-03-22", regex: /^(?:Mon,\s*)?Mar(?:ch)?\s*22\s*\((.*?)\):?/i, city: "Tokyo" },
    { key: "2027-03-23", regex: /^(?:Tue,\s*)?Mar(?:ch)?\s*23\s*\((.*?)\):?/i, city: "Tokyo" },
    { key: "2027-03-24", regex: /^(?:Wed,\s*)?Mar(?:ch)?\s*24\s*\((.*?)\):?/i, city: "Tokyo" },
    { key: "2027-03-25", regex: /^(?:Thu,\s*)?Mar(?:ch)?\s*25\s*\((.*?)\):?/i, city: "Tokyo" },
    { key: "2027-03-26", regex: /^(?:Fri,\s*)?Mar(?:ch)?\s*26\s*\((.*?)\):?/i, city: "Kyoto" },
    { key: "2027-03-27", regex: /^(?:Sat,\s*)?Mar(?:ch)?\s*27\s*\((.*?)\):?/i, city: "Kyoto" },
    { key: "2027-03-28", regex: /^(?:Sun,\s*)?Mar(?:ch)?\s*28\s*\((.*?)\):?/i, city: "Osaka" },
    { key: "2027-03-29", regex: /^(?:Mon,\s*)?Mar(?:ch)?\s*29\s*\((.*?)\):?/i, city: "Osaka" },
    { key: "2027-03-30", regex: /^(?:Tue,\s*)?Mar(?:ch)?\s*30\s*\((.*?)\):?/i, city: "Osaka" },
    { key: "2027-03-31", regex: /^(?:Wed,\s*)?Mar(?:ch)?\s*31\s*\((.*?)\):?/i, city: "Tokyo / Transit" }
  ];

  const lines = itinSection.split('\n').map(l => l.trim());

  dateConfigs.forEach((cfg) => {
    let startIdx = -1;
    let headingTitle = "";
    for (let i = 0; i < lines.length; i++) {
      let m = lines[i].match(cfg.regex);
      if (m) {
        startIdx = i;
        headingTitle = m[1].trim();
        break;
      }
    }

    if (startIdx !== -1) {
      let endIdx = lines.length;
      for (let j = startIdx + 1; j < lines.length; j++) {
        let isNextDay = dateConfigs.some(d => d.regex.test(lines[j]));
        let isNextSection = /^\d+\.\s+[A-Z]/.test(lines[j]);
        if (isNextDay || isNextSection) {
          endIdx = j;
          break;
        }
      }

      let bodyLines = [];
      let hotelFound = "";
      for (let k = startIdx + 1; k < endIdx; k++) {
        let line = lines[k].replace(/^[*\-•]+\s*/, "").trim();
        if (!line) continue;
        if (/^Overnight:\s*(.+)/i.test(line)) {
          let hMatch = line.match(/^Overnight:\s*([^,(]+)/i);
          if (hMatch) hotelFound = hMatch[1].replace(/\.$/, "").trim();
        } else {
          bodyLines.push(line);
        }
      }

      let summary = bodyLines.slice(0, 3).join(' ');
      let focus = bodyLines[0] || headingTitle;

      days[cfg.key] = {
        title: headingTitle,
        hotelName: hotelFound,
        summary: summary,
        focus: focus
      };
    }
  });

  return days;
}

// -------------------------------------------------------------
// DYNAMIC TRIP RESOLVER
// -------------------------------------------------------------
async function loadCurrentStatus() {
  let now = new Date();
  let jstStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(now);

  // 1. Live Dynamic Feed Sync with Smart Local Caching (10-minute TTL)
  let liveDocText = "";
  let fm = null;
  let cacheFile = "";
  let cacheFresh = false;
  try {
    fm = FileManager.local();
    cacheFile = fm.joinPath(fm.documentsDirectory(), "JapanTrackerFeedCache.json");
    if (fm.fileExists(cacheFile)) {
      let cached = JSON.parse(fm.readString(cacheFile));
      if (cached && cached.text) {
        liveDocText = cached.text;
        if (Date.now() - (cached.timestamp || 0) < 10 * 60 * 1000) {
          cacheFresh = true;
        }
      }
    }
  } catch(e) {}

  if (typeof DYNAMIC_FEED_URL !== "undefined" && DYNAMIC_FEED_URL && (!liveDocText || !cacheFresh)) {
    try {
      let req = new Request(DYNAMIC_FEED_URL);
      req.timeoutInterval = 4;
      let feed = await req.loadJSON();
      if (feed && feed.status === "success" && feed.fullText) {
        liveDocText = feed.fullText;
        if (fm && cacheFile) {
          fm.writeString(cacheFile, JSON.stringify({ timestamp: Date.now(), text: liveDocText }));
        }
      }
    } catch(e) {}
  }

  // 1b. Sync Live Flights & Trip Times from Section 2
  if (liveDocText) {
    try {
      let hub = parseFlightHubFromDoc(liveDocText);
      if (hub) {
        if (hub.unitedConf) FLIGHT_RESERVATION.confirmation = hub.unitedConf;
        if (hub.eTicket) FLIGHT_RESERVATION.eTicket = hub.eTicket;
        if (hub.outbound.length > 0) FLIGHT_RESERVATION.outbound = hub.outbound;
        if (hub.return.length > 0) FLIGHT_RESERVATION.return = hub.return;

        let outFlights = FLIGHT_RESERVATION.outbound.filter(x => !x.layover);
        let retFlights = FLIGHT_RESERVATION.return.filter(x => !x.layover);
        if (outFlights.length > 0 && outFlights[0].depIso) {
          LIVE_TRIP_TIMES.departureDate = new Date(outFlights[0].depIso);
        }
        let transpacOut = outFlights[outFlights.length - 1];
        if (transpacOut && transpacOut.depIso) {
          LIVE_TRIP_TIMES.outboundDepMs = new Date(transpacOut.depIso).getTime();
          LIVE_TRIP_TIMES.outboundMidMs = LIVE_TRIP_TIMES.outboundDepMs + 7 * 3600 * 1000;
        }
        if (transpacOut && transpacOut.arrIso) {
          LIVE_TRIP_TIMES.japanArrivalMs = new Date(transpacOut.arrIso).getTime();
        }
        if (retFlights.length > 0 && retFlights[0].depIso) {
          LIVE_TRIP_TIMES.returnDepMs = new Date(retFlights[0].depIso).getTime();
        }
        if (retFlights.length > 0 && retFlights[0].arrIso) {
          LIVE_TRIP_TIMES.returnMidMs = new Date(retFlights[0].arrIso).getTime();
        }
        let finalRet = retFlights[retFlights.length - 1];
        if (finalRet && finalRet.arrIso) {
          LIVE_TRIP_TIMES.returnDate = new Date(finalRet.arrIso);
        }
      }
    } catch(e) {}
  }

  let departureDate = LIVE_TRIP_TIMES.departureDate;
  let returnDate = LIVE_TRIP_TIMES.returnDate;
  let diffDays = Math.ceil((departureDate - now) / 86400000);

  // Dynamic Arrival Hotel parsing if changed in live doc
  // 2. Full Dynamic Day-to-Day Itinerary & Hotel Sync from Live Doc
  if (liveDocText) {
    try {
      let parsedDays = parseDocItinerary(liveDocText);
      if (parsedDays) {
        for (let [dateStr, pDay] of Object.entries(parsedDays)) {
          if (TRIP_SCHEDULE[dateStr]) {
            if (pDay.title) TRIP_SCHEDULE[dateStr].stage = pDay.title;
            if (pDay.summary) {
              TRIP_SCHEDULE[dateStr].statusSummary = pDay.summary;
              // Clean mediumSummary (under 95 chars) for zero-ellipsis widget face
              let shortTxt = pDay.summary.split('.')[0] + '.';
              if (shortTxt.length > 95) shortTxt = shortTxt.substring(0, 92) + '...';
              TRIP_SCHEDULE[dateStr].mediumSummary = shortTxt;
            }
            if (pDay.focus) TRIP_SCHEDULE[dateStr].todaysFocus = pDay.focus;
            // Dynamic hotel mapping
            if (pDay.hotelName) {
              if (pDay.hotelName.includes("CABIN") || pDay.hotelName.includes("Premier")) {
                TRIP_SCHEDULE[dateStr].hotel = {
                  name: "Premier Hotel Cabin",
                  fullName: "Premier Hotel -CABIN- Shinjuku",
                  address: "2-40-3 Kabukicho, Shinjuku City, Tokyo 160-0021",
                  addressJa: "東京都新宿区歌舞伎町2-40-3",
                  phone: "+81 3-3205-6300"
                };
              } else if (pDay.hotelName.includes("Citadines")) {
                TRIP_SCHEDULE[dateStr].hotel = {
                  name: "Citadines Shinjuku",
                  fullName: "Citadines Shinjuku Tokyo",
                  address: "1-28-13 Shinjuku, Shinjuku City, Tokyo 160-0022",
                  addressJa: "東京都新宿区新宿1-28-13",
                  phone: "+81 3-5379-7208"
                };
              } else if (pDay.hotelName.includes("Groove")) {
                TRIP_SCHEDULE[dateStr].hotel = {
                  name: "Hotel Groove Shinjuku",
                  address: "1-29-1 Kabukicho, Shinjuku City, Tokyo 160-0021",
                  addressJa: "東京都新宿区歌舞伎町1-29-1",
                  phone: "+81 3-6233-8888"
                };
              } else if (pDay.hotelName.includes("Solaria")) {
                TRIP_SCHEDULE[dateStr].hotel = {
                  name: "Solaria Nishitetsu Kyoto",
                  address: "509 Kaminakajimacho, Nakagyo Ward, Kyoto 604-0924",
                  addressJa: "京都府京都市中京区上中島町509",
                  phone: "+81 75-708-5757"
                };
              } else if (pDay.hotelName.toLowerCase().includes("voco")) {
                TRIP_SCHEDULE[dateStr].hotel = {
                  name: "voco Osaka Central",
                  address: "1-7-1 Kyomachibori, Nishi Ward, Osaka 550-0003",
                  addressJa: "大阪府大阪市西区京町堀1-7-1",
                  phone: "+81 6-6445-1100"
                };
              } else if (!TRIP_SCHEDULE[dateStr].hotel.name.toLowerCase().includes(pDay.hotelName.toLowerCase())) {
                TRIP_SCHEDULE[dateStr].hotel = {
                  name: pDay.hotelName,
                  address: "Updated in Master Travel Document",
                  addressJa: "",
                  phone: "N/A"
                };
              }
            }
          }
        }
      }
    } catch(e) {}
  }

  // Pre-trip mode
  if (diffDays > 0) {
    return {
      city: "Little Rock",
      stageLabel: diffDays + " days until trip",
      mapQuery: "Little Rock, AR",
      statusSummary: "Josh leaves for Japan on March 21, 2027. Once the trip begins, this box will automatically show where he is and what he's doing each day.",
      mediumSummary: "Trip starts March 21! Tap All Days ↗ to see the full 11-day schedule.",
      todaysFocus: "Preparing at home in Little Rock. Tap All Days to see the full 11-day schedule.",
      hotel: {
        name: "Little Rock, AR",
        fullName: "At Home • Little Rock, Arkansas",
        address: "Little Rock, AR (Before Trip Starts)",
        addressJa: "出発前 (アメリカ合衆国 アーカンソー州リトルロック)",
        phone: "N/A",
        note: "Josh leaves Little Rock on Sunday, March 21 at 7:00 AM. His first hotel in Tokyo will be Premier Hotel -CABIN- Shinjuku (starting March 22)."
      },
      isFlightDay: false
    };
  }

  // In-trip day-by-day lookup
  if (TRIP_SCHEDULE[jstStr]) {
    let dayData = TRIP_SCHEDULE[jstStr];
    return {
      city: dayData.city,
      stageLabel: "In Japan",
      mapQuery: dayData.mapQuery,
      statusSummary: dayData.statusSummary,
      mediumSummary: dayData.mediumSummary || dayData.statusSummary,
      todaysFocus: dayData.todaysFocus,
      hotel: dayData.hotel,
      isFlightDay: jstStr === "2027-03-21" || jstStr === "2027-03-31"
    };
  }

  // Post-trip mode
  if (now > returnDate) {
    return {
      city: "Home",
      stageLabel: "Trip Completed",
      mapQuery: "Little Rock, AR",
      statusSummary: "Josh has returned safely home from Japan! Ask him about Mt. Fuji, Kyoto temples, and the neon lights of Osaka.",
      mediumSummary: "Josh returned safely home to Little Rock! Tap Tour ↗ to review memories.",
      todaysFocus: "Unpacking souvenirs, settling back in, and recovering from transpacific jet lag.",
      hotel: {
        name: "Little Rock, AR",
        fullName: "Home Base • Little Rock, Arkansas",
        address: "Little Rock, AR, USA (Trip Completed)",
        addressJa: "アメリカ合衆国 アーカンソー州リトルロック (帰国済)",
        phone: "N/A",
        note: "Josh has returned safely home from Japan!"
      },
      isFlightDay: false
    };
  }

  // Active fallback (Tokyo Groove)
  return TRIP_SCHEDULE["2027-03-24"];
}

// -------------------------------------------------------------
// HELPER: INLINE CSS PIXEL ANIMATIONS FOR WEBVIEWS
// -------------------------------------------------------------
function getPixelCssAnimations() {
  return `
    @keyframes pixelBreathe {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(1.5px); }
    }
    @keyframes floatZzz1 {
      0% { opacity: 0; transform: translateY(6px) scale(0.6); }
      40% { opacity: 1; }
      100% { opacity: 0; transform: translateY(-16px) translateX(8px) scale(1.1); }
    }
    @keyframes floatZzz2 {
      0% { opacity: 0; transform: translateY(6px) scale(0.6); }
      40% { opacity: 1; }
      100% { opacity: 0; transform: translateY(-20px) translateX(12px) scale(1.3); }
    }
    @keyframes steamRise {
      0% { opacity: 0; transform: translateY(4px) scale(0.7); }
      50% { opacity: 0.9; }
      100% { opacity: 0; transform: translateY(-14px) translateX(3px) scale(1.2); }
    }
    @keyframes walkBounce {
      0%, 100% { transform: translateY(0) rotate(0deg); }
      25% { transform: translateY(-3px) rotate(2deg); }
      50% { transform: translateY(0) rotate(0deg); }
      75% { transform: translateY(-3px) rotate(-2deg); }
    }
    @keyframes slurpBob {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-3px); }
    }
    @keyframes planeHover {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-4px); }
    }
    .anim-breathe { animation: pixelBreathe 3s ease-in-out infinite; }
    .anim-walk { animation: walkBounce 0.6s steps(4, jump-none) infinite; }
    .anim-slurp { animation: slurpBob 1.6s ease-in-out infinite; }
    .anim-plane { animation: planeHover 2.6s ease-in-out infinite; }
    .zzz-1 { animation: floatZzz1 2.4s ease-out infinite; }
    .zzz-2 { animation: floatZzz2 2.4s ease-out infinite 1.2s; }
    .steam-1 { animation: steamRise 2s ease-out infinite; }
    .steam-2 { animation: steamRise 2s ease-out infinite 1s; }
  `;
}

function getPixelSvgSprite(stateKey) {
  let grid = PIXEL_MATRICES[stateKey] || PIXEL_MATRICES.preparing;
  let pSize = 3;
  let rects = [];
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      let ch = grid[r][c];
      let hex = PIXEL_PALETTE[ch];
      if (hex) {
        rects.push('<rect x="' + (c * pSize) + '" y="' + (r * pSize) + '" width="' + pSize + '" height="' + pSize + '" fill="' + hex + '" />');
      }
    }
  }

  let animClass = "anim-walk";
  let extras = "";
  if (stateKey === "sleep") {
    animClass = "anim-breathe";
    extras = '<g class="zzz-1"><text x="32" y="14" fill="#c084fc" font-size="9" font-family="monospace" font-weight="bold">Z</text></g><g class="zzz-2"><text x="36" y="10" fill="#e9d5ff" font-size="7" font-family="monospace" font-weight="bold">z</text></g>';
  } else if (stateKey === "morning") {
    animClass = "anim-breathe";
    extras = '<g class="steam-1"><circle cx="36" cy="18" r="1.5" fill="#f8fafc" /></g><g class="steam-2"><circle cx="38" cy="14" r="1.5" fill="#e2e8f0" /></g>';
  } else if (stateKey === "dining") {
    animClass = "anim-slurp";
    extras = '<g class="steam-1"><circle cx="30" cy="16" r="1.5" fill="#f8fafc" /></g><g class="steam-2"><circle cx="34" cy="12" r="1.5" fill="#e2e8f0" /></g>';
  } else if (stateKey === "flight") {
    animClass = "anim-plane";
  } else if (stateKey === "preparing") {
    animClass = "anim-breathe";
  }

  return '<svg viewBox="0 0 48 48" width="48" height="48" style="image-rendering: pixelated; shape-rendering: crispEdges;"><g class="' + animClass + '">' + rects.join('') + '</g>' + extras + '</svg>';
}

// -------------------------------------------------------------
// MODAL SHEET: U.S. EMBASSY CONTACT INFORMATION
// Directly presented when tapping "🇺🇸 Embassy" on widget
// -------------------------------------------------------------
async function showEmbassySheet() {
  let assets = await loadMateriaAssets();
  let dataUris = assets.dataUris || {};
  let wv = new WebView();
  wv.shouldAllowRequest = (req) => {
    let u = req.url;
    if (!u) return true;
    if (u.startsWith("http://") || u.startsWith("https://") || u.startsWith("tel:") || u.startsWith("maps:")) {
      Safari.open(u);
      return false;
    }
    return true;
  };

  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
      <title>U.S. Embassy Tokyo Contact</title>
      <style>
        :root { color-scheme: dark; }
        * { box-sizing: border-box; }
        body {
          margin: 0; padding: 20px 16px 40px 16px;
          background: #04060e radial-gradient(ellipse 85% 45% at 50% 0%, rgba(0, 72, 180, 0.2), transparent 72%) no-repeat;
          color: #ffffff;
          font-family: -apple-system, BlinkMacSystemFont, "Chakra Petch", "SF Pro Text", "Segoe UI", Roboto, sans-serif;
        }
        ${getPixelCssAnimations()}
        .header { text-align: center; margin-bottom: 20px; }
        .badge {
          display: inline-block; background: linear-gradient(155deg, #0058c4 0%, #002382 100%);
          color: #67e8f9; border: 1.5px solid #d6e4ff;
          border-radius: 5px; padding: 4px 10px; font-size: 11px; font-weight: 700;
          letter-spacing: 0.5px; text-transform: uppercase; margin-bottom: 8px;
          text-shadow: 1.5px 1.5px 0 #000;
        }
        .title { font-size: 24px; font-weight: 800; margin: 0 0 4px 0; color: #ffffff; text-shadow: 2px 2px 0 #000; }
        .subtitle { font-size: 12px; color: #9eb8e8; }
        .card {
          background: linear-gradient(155deg, #0058c4 0%, #002382 48%, #000a3c 100%);
          border: 2px solid #d6e4ff; border-radius: 6px;
          box-shadow: inset 0 0 0 2px rgba(3, 8, 36, 0.9), 0 6px 18px rgba(0,0,0,0.55);
          padding: 14px; margin-bottom: 14px;
        }
        .card-title { font-size: 13px; font-weight: 800; color: #67e8f9; text-transform: uppercase; margin-bottom: 8px; text-shadow: 1.5px 1.5px 0 #000; letter-spacing: 0.04em; }
        .btn {
          display: block; text-align: center; text-decoration: none; padding: 10px 8px; margin-top: 12px;
          border-radius: 5px; font-size: 12px; font-weight: 700; text-shadow: 1.5px 1.5px 0 #000;
          box-shadow: inset 0 0 0 1px rgba(3, 8, 36, 0.85), 0 3px 8px rgba(0,0,0,0.4);
        }
        .btn-blue { background: linear-gradient(155deg, #0058c4 0%, #001f73 100%); color: #67e8f9; border: 1.5px solid #d6e4ff; }
        .footer-note { text-align: center; font-size: 14px; color: #9eb8e8; margin-top: 24px; line-height: 1.5; }
      </style>
    </head>
    <body>
      <div class="header">
        <span class="badge">${materiaIconHtml(dataUris, "summon", 15)} Consular Assistance</span>
        <h1 class="title">U.S. Embassy in Tokyo</h1>
        <div class="subtitle">Official 24/7 phone number if an emergency ever happens in Japan</div>
      </div>

      <div class="card">
        <div class="card-title" style="color: #93c5fd; font-size: 15px;">🇺🇸 U.S. Embassy Tokyo</div>
        <div style="font-size: 16px; line-height: 1.6; color: #e2e8f0; margin-bottom: 14px;">
          <strong>Address:</strong> 1-10-5 Akasaka, Minato-ku, Tokyo<br>
          <strong>24/7 Phone:</strong> <a href="tel:+81332245000" style="color: #93c5fd; font-weight: 700;">+81 3-3224-5000</a>
        </div>
        <a class="btn btn-blue" style="font-size: 16px; padding: 14px; display: block; text-align: center; text-decoration: none; border-radius: 6px; font-weight: 700;" href="tel:+81332245000">📞 Call U.S. Embassy Tokyo</a>
      </div>

      <div class="footer-note">
        Tapping the button opens your phone dialer.<br>
        Swipe down or tap Done to close.
      </div>
    </body>
    </html>
  `;

  await wv.loadHTML(html);
  await wv.present(false);
}

// -------------------------------------------------------------
// MODAL SHEET: CURRENT HOTEL INFORMATION CARD
// Directly presented when tapping the hotel card on widget
// -------------------------------------------------------------
async function showHotelSheet(info) {
  let assets = await loadMateriaAssets();
  let dataUris = assets.dataUris || {};
  let wv = new WebView();
  wv.shouldAllowRequest = (req) => {
    let u = req.url;
    if (!u) return true;
    if (u.startsWith("http://") || u.startsWith("https://") || u.startsWith("tel:") || u.startsWith("maps:")) {
      Safari.open(u);
      return false;
    }
    return true;
  };

  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
      <title>Where Josh Is Staying</title>
      <style>
        :root { color-scheme: dark; }
        * { box-sizing: border-box; }
        body {
          margin: 0; padding: 20px 16px 40px 16px;
          background: #04060e radial-gradient(ellipse 85% 45% at 50% 0%, rgba(16, 185, 129, 0.14), rgba(0, 72, 180, 0.16), transparent 72%) no-repeat;
          color: #ffffff; font-size: 16px; line-height: 1.5;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
        }
        .header { text-align: center; margin-bottom: 20px; }
        .badge {
          display: inline-block; background: linear-gradient(155deg, #0058c4 0%, #002382 100%);
          color: #ffe066; border: 1.5px solid #d6e4ff;
          border-radius: 6px; padding: 5px 12px; font-size: 13px; font-weight: 700;
          letter-spacing: 0.4px; margin-bottom: 8px;
          text-shadow: 1.5px 1.5px 0 #000;
        }
        .title { font-size: 24px; font-weight: 800; margin: 0 0 6px 0; color: #ffffff; text-shadow: 2px 2px 0 #000; }
        .subtitle { font-size: 15px; color: #9eb8e8; }
        .card {
          background: linear-gradient(155deg, #0058c4 0%, #002382 48%, #000a3c 100%);
          border: 2px solid #d6e4ff; border-radius: 8px;
          box-shadow: inset 0 0 0 2px rgba(3, 8, 36, 0.9), 0 6px 18px rgba(0,0,0,0.55);
          padding: 18px; margin-bottom: 16px;
        }
        .card-title { font-size: 15px; font-weight: 800; color: #67e8f9; text-transform: uppercase; margin-bottom: 10px; text-shadow: 1.5px 1.5px 0 #000; letter-spacing: 0.03em; }
        .hotel-name { font-size: 20px; font-weight: 800; color: #ffffff; margin-bottom: 6px; text-shadow: 1.5px 1.5px 0 #000; }
        .hotel-addr { font-size: 15px; color: #dce8ff; line-height: 1.5; }
        .hotel-ja { font-size: 15px; color: #9eb8e8; font-family: sans-serif; margin-top: 6px; }
        .actions-row { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }
        .btn {
          text-align: center; text-decoration: none; padding: 14px; min-height: 48px;
          border-radius: 6px; font-size: 16px; font-weight: 700; text-shadow: 1.5px 1.5px 0 #000;
          box-shadow: inset 0 0 0 1px rgba(3, 8, 36, 0.85), 0 3px 8px rgba(0,0,0,0.4);
        }
        .btn-blue { background: linear-gradient(155deg, #0058c4 0%, #001f73 100%); color: #67e8f9; border: 1.5px solid #d6e4ff; }
        .btn-green { background: linear-gradient(160deg, #065f46 0%, #022c22 100%); color: #6ee7b7; border: 1.5px solid #6ee7b7; }
        .footer-note { text-align: center; font-size: 14px; color: #9eb8e8; margin-top: 24px; line-height: 1.5; }
      </style>
    </head>
    <body>
      <div class="header">
        <span class="badge">${materiaIconHtml(dataUris, "command", 15)} ${(info.hotel.phone === "N/A" || info.hotel.name.includes("Little Rock")) ? "At Home" : "Current Hotel"}</span>
        <h1 class="title">${info.hotel.fullName || info.hotel.name}</h1>
        <div class="subtitle">${(info.hotel.phone === "N/A" || info.hotel.name.includes("Little Rock")) ? "Josh is still home in Arkansas before his March 21 flight." : "Where Josh is staying right now in Japan"}</div>
      </div>

      <div class="card" style="border-color: rgba(255, 209, 102, 0.45);">
        <div class="card-title">${(info.hotel.phone === "N/A" || info.hotel.name.includes("Little Rock")) ? "Current Location" : "Current Hotel"}</div>
        <div class="hotel-name">${info.hotel.name}</div>
        <div class="hotel-addr">${info.hotel.address}</div>
        ${info.hotel.addressJa ? `<div class="hotel-ja">${info.hotel.addressJa}</div>` : ""}
        ${info.hotel.note ? `<div style="font-size: 15px; color: #ffd166; margin-top: 10px; line-height: 1.5;">${info.hotel.note}</div>` : ""}
        
        <div class="actions-row">
          <a class="btn btn-blue" href="https://maps.apple.com/?q=${encodeURIComponent(info.hotel.name + " " + info.hotel.address)}">🗺️ Open in Apple Maps</a>
          ${info.hotel.phone !== "N/A" ? `<a class="btn btn-green" href="tel:${info.hotel.phone.replace(/[^0-9+]/g, '')}">📞 Call Hotel Front Desk</a>` : ""}
        </div>
      </div>

      <div class="card">
        <div class="card-title" style="color: #93c5fd;">📍 All Hotels on Josh's Trip</div>
        <div style="font-size: 15px; color: #e2e8f0; line-height: 1.65;">
          • <strong>Tokyo Arrival (Mar 22 – 23):</strong> Premier Hotel -CABIN- Shinjuku<br>
          • <strong>Tokyo Main Stay (Mar 23 – 26):</strong> Hotel Groove Shinjuku<br>
          • <strong>Kyoto (Mar 26 – 28):</strong> Solaria Nishitetsu Hotel Kyoto Premier<br>
          • <strong>Osaka (Mar 28 – 31):</strong> voco Osaka Central<br>
          • Main suitcases are transferred directly between hotels by the tour.
        </div>
      </div>

      <div class="footer-note">
        Swipe down or tap Done to close.
      </div>
    </body>
    </html>
  `;

  await wv.loadHTML(html);
  await wv.present(false);
}

// -------------------------------------------------------------
// MODAL SHEET: FULL 11-DAY TRIP SCHEDULE
// -------------------------------------------------------------
async function showTimelineSheet() {
  let [, assets] = await Promise.all([loadCurrentStatus(), loadMateriaAssets()]);
  let dataUris = assets.dataUris || {};
  let wv = new WebView();
  wv.shouldAllowRequest = (req) => {
    let u = req.url;
    if (!u) return true;
    if (u.startsWith("http://") || u.startsWith("https://") || u.startsWith("tel:") || u.startsWith("maps:")) {
      Safari.open(u);
      return false;
    }
    return true;
  };

  let daysHtml = Object.keys(TRIP_SCHEDULE).sort().map(d => {
    let item = TRIP_SCHEDULE[d];
    let parts = d.split("-");
    let monthDay = parts[1] + "/" + parts[2];

    return `
      <div class="day-row">
        <div class="date-badge">${monthDay}</div>
        <div class="day-content">
          <div class="day-city">${item.city.toUpperCase()} • <span class="day-region">${item.region}</span></div>
          <div class="day-summary">${item.statusSummary}</div>
          <div class="day-focus"><strong>Plan:</strong> ${item.todaysFocus}</div>
          <div class="day-hotel">🏨 ${item.hotel.name}</div>
        </div>
      </div>
    `;
  }).join("");

  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
      <title>Josh's Japan Schedule</title>
      <style>
        :root { color-scheme: dark; }
        * { box-sizing: border-box; }
        body {
          margin: 0; padding: 20px 16px 40px 16px;
          background: #04060e radial-gradient(ellipse 85% 45% at 50% 0%, rgba(16, 185, 129, 0.14), rgba(0, 72, 180, 0.16), transparent 72%) no-repeat;
          color: #ffffff; font-size: 16px; line-height: 1.5;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
        }
        .header { text-align: center; margin-bottom: 20px; }
        .badge {
          display: inline-block; background: linear-gradient(155deg, #0058c4 0%, #002382 100%);
          color: #ffe066; border: 1.5px solid #d6e4ff;
          border-radius: 6px; padding: 5px 12px; font-size: 13px; font-weight: 700;
          letter-spacing: 0.4px; margin-bottom: 8px;
          text-shadow: 1.5px 1.5px 0 #000;
        }
        .title { font-size: 24px; font-weight: 800; margin: 0 0 6px 0; color: #ffffff; text-shadow: 2px 2px 0 #000; }
        .subtitle { font-size: 15px; color: #9eb8e8; }
        .day-row {
          display: flex; gap: 12px; margin-bottom: 14px;
          background: linear-gradient(155deg, #0058c4 0%, #002382 48%, #000a3c 100%);
          border: 2px solid #d6e4ff; border-radius: 8px; padding: 14px;
          box-shadow: inset 0 0 0 2px rgba(3, 8, 36, 0.9), 0 6px 16px rgba(0,0,0,0.5);
        }
        .date-badge {
          font-size: 14px; font-weight: 800; color: #ffe066;
          background: linear-gradient(160deg, rgba(0, 42, 130, 0.94), rgba(0, 12, 58, 0.96));
          border: 1.5px solid rgba(255, 224, 102, 0.7); border-radius: 6px;
          padding: 8px 10px; align-self: flex-start; text-align: center;
          text-shadow: 1.5px 1.5px 0 #000;
        }
        .day-content { flex: 1; }
        .day-city { font-size: 16px; font-weight: 800; color: #ffffff; margin-bottom: 4px; text-shadow: 1.5px 1.5px 0 #000; }
        .day-region { font-size: 14px; color: #67e8f9; font-weight: 700; }
        .day-summary { font-size: 15px; color: #e2e8f0; line-height: 1.5; margin-bottom: 6px; }
        .day-focus { font-size: 14px; color: #cbd5e1; margin-bottom: 6px; line-height: 1.45; }
        .day-hotel { font-size: 14px; font-weight: 700; color: #ffe066; text-shadow: 1px 1px 0 #000; }
        .footer-note { text-align: center; font-size: 14px; color: #9eb8e8; margin-top: 24px; }
      </style>
    </head>
    <body>
      <div class="header">
        <span class="badge">${materiaIconHtml(dataUris, "magic", 15)} Day-by-Day Schedule</span>
        <h1 class="title">Josh's Japan Trip</h1>
        <div class="subtitle">March 21 – March 31, 2027 • Tokyo, Mt. Fuji, Kyoto &amp; Osaka</div>
      </div>

      ${daysHtml}

      <div style="text-align: center; margin: 24px 0 10px 0;">
        <a href="${WEB_DASHBOARD_URL}" style="display: inline-block; background: linear-gradient(145deg, #0066db 0%, #002a8f 100%); border: 1.5px solid #d6e4ff; color: #ffe066; text-decoration: none; font-size: 16px; font-weight: 700; padding: 12px 20px; border-radius: 6px; text-shadow: 1.5px 1.5px 0 #000; box-shadow: inset 0 0 0 1px rgba(3, 8, 36, 0.85), 0 4px 12px rgba(0,0,0,0.5);">🌐 Open Live Web Page ↗</a>
      </div>

      <div class="footer-note">
        Swipe down or tap Done to close.
      </div>
    </body>
    </html>
  `;

  await wv.loadHTML(html);
  await wv.present(false);
}

// -------------------------------------------------------------
// MODAL SHEET: FLIGHTS & LIVE FLIGHT STATUS
// -------------------------------------------------------------
async function showFlightsSheet() {
  let [, assets] = await Promise.all([loadCurrentStatus(), loadMateriaAssets()]);
  let dataUris = assets.dataUris || {};
  let wv = new WebView();
  wv.shouldAllowRequest = (req) => {
    let u = req.url;
    if (!u) return true;
    if (u.startsWith("http://") || u.startsWith("https://") || u.startsWith("tel:") || u.startsWith("maps:")) {
      Safari.open(u);
      return false;
    }
    return true;
  };

  let outboundHtml = FLIGHT_RESERVATION.outbound.map(leg => {
    if (leg.layover) {
      return `
        <div class="layover-box">
          <span class="layover-icon">⏳</span>
          <span class="layover-title">Layover in ${leg.city} (${leg.duration})</span>
          <div class="layover-notes">${leg.notes}</div>
        </div>
      `;
    }
    return `
      <div class="flight-card">
        <div class="flight-header">
          <div>
            <span class="flight-num">${leg.flightNumber}</span>
            <div class="flight-aircraft">${leg.aircraft}</div>
          </div>
          <a class="track-btn" href="${leg.flightAwareUrl}">Check Flight Status ✈️</a>
        </div>
        <div class="route-row">
          <div class="airport-col">
            <span class="airport-code">${leg.depCode}</span>
            <span class="airport-city">${leg.depCity}</span>
            <span class="airport-time">${leg.depTime}</span>
          </div>
          <div class="arrow-col">
            <span class="arrow-line">➔</span>
            <span class="duration">${leg.duration}</span>
          </div>
          <div class="airport-col right-col">
            <span class="airport-code">${leg.arrCode}</span>
            <span class="airport-city">${leg.arrCity}</span>
            <span class="airport-time">${leg.arrTime}</span>
          </div>
        </div>
        <div class="flight-notes">${leg.notes}</div>
      </div>
    `;
  }).join("");

  let returnHtml = FLIGHT_RESERVATION.return.map(leg => {
    if (leg.layover) {
      return `
        <div class="layover-box">
          <span class="layover-icon">⏳</span>
          <span class="layover-title">Layover in ${leg.city} (${leg.duration})</span>
          <div class="layover-notes">${leg.notes}</div>
        </div>
      `;
    }
    return `
      <div class="flight-card">
        <div class="flight-header">
          <div>
            <span class="flight-num">${leg.flightNumber}</span>
            <div class="flight-aircraft">${leg.aircraft}</div>
          </div>
          <a class="track-btn" href="${leg.flightAwareUrl}">Check Flight Status ✈️</a>
        </div>
        <div class="route-row">
          <div class="airport-col">
            <span class="airport-code">${leg.depCode}</span>
            <span class="airport-city">${leg.depCity}</span>
            <span class="airport-time">${leg.depTime}</span>
          </div>
          <div class="arrow-col">
            <span class="arrow-line">➔</span>
            <span class="duration">${leg.duration}</span>
          </div>
          <div class="airport-col right-col">
            <span class="airport-code">${leg.arrCode}</span>
            <span class="airport-city">${leg.arrCity}</span>
            <span class="airport-time">${leg.arrTime}</span>
          </div>
        </div>
        <div class="flight-notes">${leg.notes}</div>
      </div>
    `;
  }).join("");

  let html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
      <title>Josh's Flights</title>
      <style>
        :root { color-scheme: dark; }
        * { box-sizing: border-box; }
        body {
          margin: 0; padding: 20px 16px 40px 16px;
          background: #04060e radial-gradient(ellipse 85% 45% at 50% 0%, rgba(16, 185, 129, 0.14), rgba(0, 72, 180, 0.16), transparent 72%) no-repeat;
          color: #ffffff; font-size: 16px; line-height: 1.5;
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
        }
        .header { text-align: center; margin-bottom: 20px; }
        .badge {
          display: inline-block; background: linear-gradient(155deg, #0058c4 0%, #002382 100%);
          color: #67e8f9; border: 1.5px solid #d6e4ff;
          border-radius: 6px; padding: 5px 12px; font-size: 13px; font-weight: 700;
          letter-spacing: 0.4px; margin-bottom: 8px;
          text-shadow: 1.5px 1.5px 0 #000;
        }
        .title { font-size: 24px; font-weight: 800; margin: 0 0 6px 0; color: #ffffff; text-shadow: 2px 2px 0 #000; }
        .subtitle { font-size: 15px; color: #9eb8e8; }
        .pax-card {
          background: linear-gradient(155deg, #0058c4 0%, #002382 48%, #000a3c 100%);
          border: 2px solid #d6e4ff; border-radius: 8px;
          box-shadow: inset 0 0 0 2px rgba(3, 8, 36, 0.9), 0 6px 16px rgba(0,0,0,0.5);
          padding: 14px 16px; margin-bottom: 20px; font-size: 15px; line-height: 1.6;
        }
        .section-title {
          font-size: 15px; font-weight: 800; color: #67e8f9;
          letter-spacing: 0.5px; text-transform: uppercase; margin: 22px 0 10px 4px;
          text-shadow: 1.5px 1.5px 0 #000;
        }
        .flight-card {
          background: linear-gradient(155deg, #0058c4 0%, #002382 48%, #000a3c 100%);
          border: 2px solid #d6e4ff; border-radius: 8px;
          box-shadow: inset 0 0 0 2px rgba(3, 8, 36, 0.9), 0 6px 16px rgba(0,0,0,0.5);
          padding: 16px; margin-bottom: 12px;
        }
        .flight-header {
          display: flex; justify-content: space-between; align-items: center; gap: 10px;
          margin-bottom: 12px; border-bottom: 1px solid rgba(214,228,255,0.22); padding-bottom: 10px;
        }
        .flight-num { font-size: 17px; font-weight: 800; color: #ffffff; text-shadow: 1.5px 1.5px 0 #000; display: block; }
        .flight-aircraft { font-size: 13px; color: #9eb8e8; }
        .track-btn {
          background: linear-gradient(160deg, rgba(0, 42, 130, 0.94), rgba(0, 12, 58, 0.96));
          color: #67e8f9; border: 1.5px solid #d6e4ff; text-decoration: none;
          font-size: 14px; font-weight: 700; padding: 8px 12px; border-radius: 6px;
          text-shadow: 1px 1px 0 #000; white-space: nowrap;
        }
        .route-row { display: flex; justify-content: space-between; align-items: center; margin: 12px 0; }
        .airport-col { flex: 1; }
        .right-col { text-align: right; }
        .airport-code { font-size: 22px; font-weight: 900; color: #ffe066; display: block; text-shadow: 1.5px 1.5px 0 #000; }
        .airport-city { font-size: 14px; color: #dce8ff; display: block; margin-top: 2px; font-weight: 600; }
        .airport-time { font-size: 14px; font-weight: 600; color: #9eb8e8; display: block; margin-top: 4px; }
        .arrow-col { text-align: center; padding: 0 10px; }
        .arrow-line { font-size: 16px; color: #67e8f9; }
        .duration { font-size: 13px; color: #9eb8e8; display: block; margin-top: 2px; }
        .flight-notes { font-size: 14px; color: #e2e8f0; line-height: 1.5; border-top: 1px solid rgba(214,228,255,0.16); padding-top: 10px; margin-top: 10px; }
        .layover-box {
          background: rgba(120, 72, 0, 0.28); border: 1.5px dashed rgba(255, 224, 102, 0.55);
          border-radius: 6px; padding: 12px 14px; margin-bottom: 12px; font-size: 15px;
        }
        .layover-title { font-weight: 700; color: #ffe066; text-shadow: 1px 1px 0 #000; }
        .layover-notes { font-size: 14px; color: #dce8ff; margin-top: 4px; line-height: 1.45; }
        .shinkansen-card {
          background: linear-gradient(155deg, #0058c4 0%, #002382 48%, #000a3c 100%);
          border: 2px solid #d6e4ff; border-radius: 8px;
          box-shadow: inset 0 0 0 2px rgba(3, 8, 36, 0.9), 0 6px 16px rgba(0,0,0,0.5);
          padding: 14px 16px; margin-top: 12px;
        }
        .bullet-title { font-size: 16px; font-weight: 700; color: #6ee7b7; margin-bottom: 6px; text-shadow: 1px 1px 0 #000; }
        .bullet-desc { font-size: 15px; color: #e2e8f0; line-height: 1.55; }
        .footer-note { text-align: center; font-size: 14px; color: #9eb8e8; margin-top: 26px; }
      </style>
    </head>
    <body>
      <div class="header">
        <span class="badge">${materiaIconHtml(dataUris, "support", 15)} Josh's Flights</span>
        <h1 class="title">Flight &amp; Train Times</h1>
        <div class="subtitle">United Airlines &amp; All Nippon Airways (ANA)</div>
      </div>

      <div class="pax-card">
        <strong>Passenger:</strong> ${FLIGHT_RESERVATION.passenger}<br>
        <strong>Confirmation:</strong> <span style="font-family: monospace; color: #ffd166; font-weight: 700;">${FLIGHT_RESERVATION.confirmation}</span><br>
        <strong>eTicket:</strong> <span style="font-family: monospace; color: #ffd166;">${FLIGHT_RESERVATION.eTicket}</span>
      </div>

      <div class="section-title">Going to Japan (March 21 – 22)</div>
      ${outboundHtml}

      <div class="section-title">Coming Home (March 31)</div>
      ${returnHtml}

      <div class="section-title">Bullet Trains in Japan</div>
      <div class="shinkansen-card">
        <div class="bullet-title">🚅 Nozomi No. 23 (Tokyo ➔ Kyoto)</div>
        <div class="bullet-desc">
          • <strong>Friday, March 26:</strong> Leaves Tokyo 10:12 AM, arrives Kyoto 12:23 PM (2h 11m).<br>
          • Main luggage is transferred to the hotel by the tour.
        </div>
      </div>
      <div class="shinkansen-card" style="margin-top: 10px;">
        <div class="bullet-title">🚅 Nozomi &amp; Narita Express (Osaka ➔ Airport)</div>
        <div class="bullet-desc">
          • <strong>Wednesday, March 31:</strong> Leaves Shin-Osaka 9:15 AM, arrives Shinagawa 11:30 AM, then takes the Narita Express (~11:50 AM – 12:55 PM) straight to Narita Terminal 1.
        </div>
      </div>

      <div class="footer-note">
        Tap "Check Flight Status ✈️" to see live plane status in your browser.<br>
        Swipe down or tap Done to close.
      </div>
    </body>
    </html>
  `;

  await wv.loadHTML(html);
  await wv.present(false);
}
