/* app.js */
/* Frontend Script for AnimeXin Cloned Portal */

// Global helper to decode HTML entities efficiently (reusing a single element to avoid DOM thrashing)
const tempTextArea = document.createElement('textarea');
function decodeHTMLEntities(str) {
    if (!str) return '';
    if (!str.includes('&')) return str; // Fast path for strings without entities
    tempTextArea.innerHTML = str;
    return tempTextArea.value;
}

// Global State
let allVideos = [];
let filteredVideos = [];
let filteredSeries = [];
let fullVideoDetails = [];
let isFullDetailsLoaded = false;
let isFullDetailsLoading = false;
let activeFilter = 'All';
let isSyncing = false;
let syncIntervalId = null;
let catalogLayout = 'grid'; // 'grid' or 'list'
let currentView = 'episodes'; // 'episodes' or 'anime'
let currentDetailedVideo = null;
let allAnimeVideos = [];
let isAnimeCatalogLoaded = false;
let activeSourceFilter = 'all'; // 'all' | 'donghua' | 'anime'
const animeSeriesCache = new Map();
let currentAnimeSeriesEpisodes = null;
let autoSwitchInterval = null;

const safeLocalStorage = {
    getItem(key) {
        try {
            return localStorage.getItem(key);
        } catch (e) {
            console.warn("localStorage not available:", e);
            return null;
        }
    },
    setItem(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (e) {
            console.warn("localStorage write failed:", e);
        }
    }
};

let currentPage = 1;
const itemsPerPage = 24;

// Firebase Configuration (to be filled by the user)
const firebaseConfig = {
  apiKey: "AIzaSyAJw32edVN_6VA1Al-BvgN97zAMv34Swm8",
  authDomain: "fallenanime-20ea1.firebaseapp.com",
  projectId: "fallenanime-20ea1",
  storageBucket: "fallenanime-20ea1.firebasestorage.app",
  messagingSenderId: "737557456886",
  appId: "1:737557456886:web:8d3cacc26097b6381189d7",
  measurementId: "G-M0V80EJSPX"
};

// Global Firebase Instance Pointers
let firebaseApp = null;
let auth = null;
let db = null;

// User Account and History State
let currentUser = null;
let userFavorites = [];
let userWatched = [];
let activeNavFilter = 'All'; // 'All' or 'Favorites'

function sanitizeTitle(title) {
    if (!title) return '';
    return title
        .replace(/[\u2018\u2019’]|â\u0080\u0099|â|Â|Ã|ï¿½|\?\?|AA\?AT/g, "'")
        .replace(/Beyond Time[^\s]+s Gaze/gi, "Beyond Time's Gaze")
        .replace(/A Record Of Mortal[^\s]+s Journey/gi, "A Record of Mortal's Journey")
        .replace(/\s*[-–]\s*AnimeXin(?:\.dev)?/gi, '')
        .replace(/\s*Subtitle\s*[-–]\s*AnimeXin(?:\.dev)?/gi, '')
        .replace(/\s*[-–]\s*Lucifer\s*Donghua/gi, '')
        .replace(/\s*Lucifer\s*Donghua/gi, '')
        .replace(/\.in\s*-\s*Chinese\/Donghua Anime Stream/gi, '')
        .replace(/AnimeXin(?:\.dev)?/gi, 'FallenAnime')
        .replace(/\s+/g, ' ')
        .trim();
}

// DOM Elements
const logoBtn = document.getElementById('logo-btn');
const searchInput = document.getElementById('search-input');
const navAll = document.getElementById('nav-all');
const navFavorites = document.getElementById('nav-favorites');
const navHistory = document.getElementById('nav-history');
const openSyncBtn = document.getElementById('open-sync-btn');
const closeSyncBtn = document.getElementById('close-sync-btn');
const syncOverlay = document.getElementById('sync-overlay');
const triggerSyncBtn = document.getElementById('trigger-sync-btn');

const syncBanner = document.getElementById('sync-banner');
const syncBannerText = document.getElementById('sync-banner-text');
const watchSection = document.getElementById('watch-section');
const playerContainer = document.getElementById('player-container');
const watchTitle = document.getElementById('watch-title');
const watchDate = document.getElementById('watch-date');
const mirrorSelect = document.getElementById('mirror-select');
const watchDescription = document.getElementById('watch-description');
const watchCategories = document.getElementById('watch-categories');
const floatingScrollDownBtn = document.getElementById('floating-scroll-down-btn');
const sidebarList = document.getElementById('sidebar-list');

const catalogSection = document.getElementById('catalog-section');
const catalogHeading = document.getElementById('catalog-heading');
const catalogGrid = document.getElementById('catalog-grid');
const genreFilters = document.getElementById('genre-filters');
const layoutGridBtn = document.getElementById('layout-grid-btn');
const layoutListBtn = document.getElementById('layout-list-btn');
const navAnime = document.getElementById('nav-anime');
const drawerNavAnime = document.getElementById('drawer-nav-anime');
const sortContainer = document.getElementById('sort-container');
const catalogSort = document.getElementById('catalog-sort');

const scheduleSection = document.getElementById('schedule-section');
const popularSection = document.getElementById('popular-section');
const popularCarousel = document.getElementById('popular-carousel');
const popularAnimeSection = document.getElementById('popular-anime-section');
const popularAnimeCarousel = document.getElementById('popular-anime-carousel');
const heroSpotlight = document.getElementById('hero-spotlight');
const btnExploreAnime = document.getElementById('btn-explore-anime');

const dbCount = document.getElementById('db-count');
const syncStatusIndicator = document.getElementById('sync-status-indicator');
const lastSyncTime = document.getElementById('last-sync-time');
const consoleLog = document.getElementById('console-log');

const chatToggleBtn = document.getElementById('chat-toggle-btn');
const chatCloseBtn = document.getElementById('chat-close-btn');
const chatDrawer = document.getElementById('chat-drawer');

// Initialization
document.addEventListener('DOMContentLoaded', () => {
    loadPlaybackProgress();
    initEnhancerAndResumeControls();
    initAuth();
    loadDatabase();
    loadAnimeDatabase();
    setupEventListeners();
    if (window.location.search.includes('admin=true') || window.location.hash.includes('admin') || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        checkSyncStatusOnStart();
    }
    initChatCounter();
    initLiveChat();
    renderContinueWatchingSection();
    
    // Admin mode check to display Sync Hub button
    if (window.location.search.includes('admin=true') || window.location.hash.includes('admin')) {
        if (openSyncBtn) openSyncBtn.style.display = 'inline-flex';
    } else {
        if (openSyncBtn) openSyncBtn.style.display = 'none';
    }
});

// Universal resilient image error handler (3-tier fallback)
window.handleImageError = function(img) {
    if (!img) return;
    const currentSrc = img.src || '';
    const attempts = parseInt(img.dataset.failCount || '0', 10);
    img.dataset.failCount = attempts + 1;
    
    // Tier 1: If it was loading from local anime/thumbnails/ or thumbnails/, try jsDelivr CDN
    if (attempts === 0 && currentSrc.includes('animenosub.to/') && !currentSrc.includes('wp.com')) { img.src = currentSrc.replace(/^https?:\/\/animenosub\.to\//i, 'https://i0.wp.com/animenosub.to/'); return; }
    if (attempts === 0 && currentSrc.includes('anime/thumbnails/')) {
        const file = currentSrc.split('anime/thumbnails/').pop().split('?')[0];
        img.src = 'https://cdn.jsdelivr.net/gh/jummybilal794-lab/FallenAnime@main/anime/thumbnails/' + file;
        return;
    }
    if (attempts === 0 && currentSrc.includes('thumbnails/')) {
        const file = currentSrc.split('/').pop().split('?')[0];
        img.src = 'https://cdn.jsdelivr.net/gh/jummybilal794-lab/FallenAnime@main/thumbnails/' + file;
        return;
    }
    
    // Tier 2: Try known local anime series thumbnail or Donghua series thumbnail by title before logo fallback
    const slugAttr = img.dataset ? img.dataset.seriesSlug : '';
    if (attempts <= 1 && slugAttr && typeof allAnimeVideos !== 'undefined') {
        const matchAnime = allAnimeVideos.find(v => v.seriesSlug === slugAttr && v.thumbnail && v.thumbnail.includes('anime/thumbnails/'));
        if (matchAnime && !currentSrc.endsWith(matchAnime.thumbnail)) {
            img.src = matchAnime.thumbnail;
            return;
        }
    }
    if (attempts <= 1 && img.alt && typeof getFallbackThumbnailForTitle === 'function') {
        const seriesThumb = getFallbackThumbnailForTitle(img.alt);
        if (seriesThumb && !currentSrc.endsWith(seriesThumb)) {
            img.src = seriesThumb;
            return;
        }
    }
    
    // Tier 3: Final fallback to logo.png
    img.onerror = null;
    img.src = 'logo.png';
    img.style.objectFit = 'contain';
    img.style.padding = '20px';
    img.style.backgroundColor = '#0d0e15';
};

// Fix image URL to point to clean local repository thumbnails
function fixThumbnailUrl(url) {
    if (!url || url === 'logo.png') return 'logo.png';
    if (url.startsWith('thumbnails/')) {
        return url;
    }
    if (url.includes('cdn.jsdelivr.net/gh/jummybilal794-lab/FallenAnime@main/thumbnails/')) {
        return 'thumbnails/' + url.split('/').pop();
    }
    if (url.includes('raw.githubusercontent.com/jummybilal794-lab/FallenAnime/main/thumbnails/')) {
        return 'thumbnails/' + url.split('/').pop();
    }
    if (url.includes('animexin.dev/wp-content/uploads/') || url.includes('animexin.vip/wp-content/uploads/')) {
        const file = url.split('/').pop();
        return 'thumbnails/' + file;
    }
    if (url.includes('luciferdonghua.in/wp-content/uploads/') && !url.includes('wp.com')) {
        return url.replace('https://luciferdonghua.in/', 'https://i0.wp.com/luciferdonghua.in/');
    }
    return url;
}
// Normalizes and maps thumbnails to clean series versions by source (Animexin vs LuciferDonghua)
const SERIES_THUMBNAIL_FALLBACK_MAP = {
    "beyond time": "Beyond-Time-Gaze-S2.webp",
    "mortal": "A-record-Mortal-2026.jpg",
    "battle through the heavens": "BTTH-S5-Ax.jpg",
    "battle through the heaven": "BTTH-S5-Ax.jpg",
    "ancient god sovereign": "Ancient-God-Sovereign.jpg",
    "against the sky supreme": "against-the-sky-supreme.webp",
    "against the gods": "Against-the-Gods.jpg",
    "spiritual realm walker": "Spiritual-Realm-Walker.jpg",
    "yi nian yong heng": "A-Will-Eternal.jpg",
    "a will eternal": "A-Will-Eternal.jpg",
    "raised by demons": "Raised-by-Demons-Panda-Li.jpg",
    "panda li": "Raised-by-Demons-Panda-Li.jpg",
    "aliens among immortals": "Aliens-Among-Immortals.jpg",
    "under the gate": "Under-the-Gate.jpg",
    "the great ruler": "The-Great-Ruler-3D.jpg",
    "eternal supreme": "The-Eternal-Supreme-Li-Yunxiao-New.jpg",
    "li yunxiao": "The-Eternal-Supreme-Li-Yunxiao-New.jpg",
    "renegade immortal": "Renegade-Immortal-Ascendant.jpg",
    "martial master": "Martial-Master-2026.jpg",
    "tales of herding gods": "Tales-of-Herding-Gods-Arc.jpg",
    "golden curse": "Golden-Curse.jpg",
    "ten thousand worlds": "Wan-Jie-Du-Zun-2026.jpg",
    "wan jie du zun": "Wan-Jie-Du-Zun-2026.jpg",
    "tales of demons and gods": "Tales-of-Demons-and-Gods.jpg",
    "refining qi": "100-000-Years-of-Refining-Qi.jpg",
    "a good day to ascend": "A-Good-Day-to-Ascend.jpg",
    "soul land 2": "Soul-Land-2-Tang-Sect.jpg",
    "the demon hunter": "The-Demon-Hunter.jpg",
    "supreme god emperor": "Supreme-God-Emperor.jpg",
    "perfect world": "perfect-world-04-26.jpg",
    "shrouding the heavens": "Shrouding-the-Heavens-Arc.jpg",
    "swallowed star": "Swallowed-Star-S5.jpg",
    "throne of seal": "Throne-of-Seal-Shen-Yin-Wangzuo.webp",
    "gu an": "Gu-An.jpg",
    "jade dynasty": "Jade-Dynasty.jpg",
    "slay the gods": "Slay-The-Gods.jpg",
    "immortality": "Immortality-Yong-Sheng.jpg",
    "ever night": "Ever-Night.jpg",
    "martial universe": "Martial-Universe-Wu-Dong-Qian-Kun-Season-7.jpg",
    "purple river": "Purple-River.jpg"
};

function getFallbackThumbnailForTitle(title) {
    if (!title) return '';
    const lower = title.toLowerCase();
    for (const [k, file] of Object.entries(SERIES_THUMBNAIL_FALLBACK_MAP)) {
        if (lower.includes(k)) return 'thumbnails/' + file;
    }
    return '';
}

function normalizeThumbnails() {
    const cleanThumbsAnimexin = {};
    const cleanThumbsLucifer = {};

    const animexinFallbackMap = {
        "beyond time": "Beyond-Time-Gaze-S2.webp",
        "mortal": "A-record-Mortal-Journey-2026.jpg",
        "battle through the heavens": "BTTH-S5-Ax.jpg",
        "battle through the heaven": "BTTH-S5-Ax.jpg",
        "ancient god sovereign": "Ancient-God-Sovereign.jpg",
        "against the sky supreme": "against-the-sky-supreme.webp",
        "against the gods": "Against-the-Gods.jpg",
        "spiritual realm walker": "Spiritual-Realm-Walker.jpg",
        "yi nian yong heng": "A-Will-Eternal.jpg",
        "a will eternal": "A-Will-Eternal.jpg",
        "raised by demons": "Raised-by-Demons-Panda-Li.jpg",
        "panda li": "Raised-by-Demons-Panda-Li.jpg",
        "aliens among immortals": "Aliens-Among-Immortals.jpg",
        "under the gate": "Under-the-Gate.jpg",
        "the great ruler": "The-Great-Ruler-3D.jpg",
        "eternal supreme": "The-Eternal-Supreme-Li-Yunxiao-New.jpg",
        "li yunxiao": "The-Eternal-Supreme-Li-Yunxiao-New.jpg",
        "li yun xiao": "The-Eternal-Supreme-Li-Yunxiao-New.jpg",
        "lingwu": "Lingwu-Continent-2024.jpg",
        "renegade immortal": "Renegade-Immortal-Ascendant.jpg",
        "martial master": "Martial-Master-2026.jpg",
        "tales of herding gods": "Tales-of-Herding-Gods-Arc.jpg",
        "golden curse": "Golden-Curse.jpg",
        "golden wug": "Golden-Curse.jpg",
        "ten thousand worlds": "Wan-Jie-Du-Zun-2026.jpg",
        "wan jie du zun": "Wan-Jie-Du-Zun-2026.jpg",
        "wan-jie-du-zun": "Wan-Jie-Du-Zun-2026.jpg",
        "tales of demons and gods": "Tales-of-Demons-and-Gods.jpg",
        "tales demon": "Tales-of-Demons-and-Gods.jpg",
        "refining qi": "100-000-Years-of-Refining-Qi.jpg",
        "100.000": "100-000-Years-of-Refining-Qi.jpg",
        "100,000": "100-000-Years-of-Refining-Qi.jpg",
        "a good day to ascend": "A-Good-Day-to-Ascend.jpg",
        "soul land 2": "Soul-Land-2-Tang-Sect.jpg",
        "the demon hunter": "The-Demon-Hunter.jpg",
        "chang yuan tu": "The-Demon-Hunter.jpg",
        "supreme god emperor": "Supreme-God-Emperor.jpg",
        "perfect world": "perfect-world-04-26.jpg",
        "wanmei shijie": "perfect-world-04-26.jpg",
        "shrouding the heavens": "Shrouding-the-Heavens-Arc.jpg",
        "swallowed star": "Swallowed-Star-S5.jpg",
        "throne of seal": "Throne-of-Seal-Shen-Yin-Wangzuo.webp",
        "gu an": "Gu-An.jpg",
        "one slash to the heavens": "Gu-An.jpg",
        "bu liang ren": "Bu-Liang-Ren.jpg",
        "kings avatar": "The-Kings-Avatar-For-The-Glory.jpg",
        "king's avatar": "The-Kings-Avatar-For-The-Glory.jpg",
        "hundred demons": "Manual-of-Hundred-Demons.jpg",
        "my cultivator girlfriend": "My-Cultivator-Girlfriend.jpg",
        "wings of the world": "Wings-of-the-World.jpg",
        "demon spirit seed manual": "Demon-Spirit-Seed-Manual.jpg",
        "battle through": "BTTH-S5-Ax.jpg",
        "purple river": "zichuan.png",
        "zi chuan": "zichuan.png",
        "zichuan": "zichuan.png",
        "ze tian ji": "Way-Of-Choices-HD.jpg",
        "way of choices": "Way-Of-Choices-HD.jpg",
        "wan jie xian zong": "wonderland-s5.png",
        "wan jie xian zhong": "wonderland-s5.png",
        "wonderland": "wonderland-s5.png",
        "wan jie shen zhu": "Lord-of-the-Universe.jpg",
        "lord of the universe": "Lord-of-the-Universe.jpg",
        "wan jie chun qiu": "Spring-and-Autumn-of-Ten-Thousand-Worlds.jpg",
        "spring and autumn": "Spring-and-Autumn-of-Ten-Thousand-Worlds.jpg",
        "rakshasa street": "Rakshasa-Street.jpg",
        "spirit guardian": "Spirit-Guardian.jpg",
        "ling yu": "Spirit-Realm.jpg",
        "spirit realm": "Spirit-Realm.jpg",
        "different world medicine shop": "Different-World-Medicine-Shop.jpg",
        "reversal dimension": "Reversal-Dimension.jpg",
        "dubu xiaoyao": "Dubu-Xiaoyao-One-Step-Forward-Freedom.jpg",
        "spirit sword sovereign": "Spirit-Sword-Sovereign-S3-Poster.jpg",
        "peerless martial spirit": "Peerless-Martial-Spirit.webp",
        "big brother": "Big-Brother.jpg",
        "apotheosis": "Apotheosis-Season-3-1.jpg",
        "glorious revenge of ye feng": "Glorious-Revenge-of-Ye-Feng.jpg",
        "star martial god technique": "Star-Martial-God-Technique.jpg",
        "tian huang zhen shen": "Tian-Huang-Zhen-Shen.jpg",
        "twin martial souls": "Twin-Martial-Souls.jpg",
        "god of all world": "God-of-All-World.jpg",
        "jade dynasty": "Jade-Dynasty.jpg",
        "slay the gods": "Slay-The-Gods.jpg",
        "immortality": "Immortality-Yong-Sheng.jpg",
        "yong sheng": "Immortality-Yong-Sheng.jpg",
        "ever night": "Ever-Night.jpg",
        "walking the way all alone": "Walking-the-Way-All-Alone.jpg",
        "the new chronicles": "The-new-chronicles-of-extraordinary-Beings-Preface.jpg",
        "i am the blade": "I-Am-The-Blade.jpg",
        "nine suns": "Nine-Suns-God-King.jpg",
        "divine manifestation": "divine-manifestation-1.jpg",
        "martial universe": "Martial-Universe.jpg",
        "lord of mysteries": "Lord-of-Mysteries.jpg",
        "full-time magister": "Full-Time-Magister.jpg",
        "dragons triumph": "Dragons-Triumph-in-the-Celestial-Realm.jpg",
        "all female spies": "All-Female-Spies-Are-in-My-Sect.jpg",
        "legend of xianwu": "Legend-of-Xianwu.jpg",
        "immortal cultivators vs superheroes": "Immortal-Cultivator-In-The-City.jpg",
        "wuhun continent": "Wuhun-Continent.jpg",
        "land of miracles": "The-Land-of-Miracles.jpg",
        "sacred ruins": "The-Sacred-Ruins.jpg",
        "ling cage": "Spirit-Cage-S2.jpg"
    };

    const luciferFallbackMap = {
        "supreme god emperor": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2020/05/supreme-god-emperor-wu-shang-shen-di-season-02.webp",
        "wu shang shen di": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2020/05/supreme-god-emperor-wu-shang-shen-di-season-02.webp",
        "ten thousand worlds": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2021/04/ten-thousand-worlds-season-2-lucifer-donghua.webp",
        "wan jie du zun": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2021/04/ten-thousand-worlds-season-2-lucifer-donghua.webp",
        "immortal tomb": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2022/10/immortal-tomb-lucifer-donghua.webp",
        "xian mu": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2022/10/immortal-tomb-lucifer-donghua.webp",
        "a will eternal": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2021/02/a-will-eternal-season-2.webp",
        "yi nian yong heng": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2021/02/a-will-eternal-season-2.webp",
        "swallowed star": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2026/02/swallowed-star-season-2-lucifer-donghua.webp",
        "perfect world": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2021/04/perfect-world-lucifer-donghua.webp",
        "wanmei shijie": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2021/04/perfect-world-lucifer-donghua.webp",
        "renegade immortal": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/09/renegade-immortal-lucifer-donghua.webp",
        "xian ni": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/09/renegade-immortal-lucifer-donghua.webp",
        "martial master": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2020/03/martial-master-lucifer-donghua.webp",
        "wu shen zhu zai": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2020/03/martial-master-lucifer-donghua.webp",
        "tales of demons and gods": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/01/tales-of-demons-and-gods-season-7-lucifer-donghua.webp",
        "yao shen ji": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/01/tales-of-demons-and-gods-season-7-lucifer-donghua.webp",
        "battle through the heavens": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2022/07/battle-through-the-heavens-season-5-lucifer-donghua.webp",
        "doupo cangqiong": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2022/07/battle-through-the-heavens-season-5-lucifer-donghua.webp",
        "against the sky supreme": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2021/07/against-the-sky-supreme-lucifer-donghua.webp",
        "ni tian zhizun": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2021/07/against-the-sky-supreme-lucifer-donghua.webp",
        "shrouding the heavens": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/05/shrouding-the-heavens-lucifer-donghua.webp",
        "zhe tian": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/05/shrouding-the-heavens-lucifer-donghua.webp",
        "the great ruler": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/07/the-great-ruler-3d-lucifer-donghua.webp",
        "da zhu zai": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/07/the-great-ruler-3d-lucifer-donghua.webp",
        "soul land 2": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/06/soul-land-2-the-peerless-tang-sect-lucifer-donghua.webp",
        "peerless tang sect": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/06/soul-land-2-the-peerless-tang-sect-lucifer-donghua.webp",
        "the demon hunter": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/06/the-demon-hunter-lucifer-donghua.webp",
        "chang yuan tu": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/06/the-demon-hunter-lucifer-donghua.webp",
        "eternal supreme": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/05/the-eternal-supreme-lucifer-donghua.webp",
        "wan gu shen hua": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/05/the-eternal-supreme-lucifer-donghua.webp",
        "qi refining": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/02/one-hundred-thousand-years-of-qi-refining-lucifer-donghua.webp",
        "refining qi": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2023/02/one-hundred-thousand-years-of-qi-refining-lucifer-donghua.webp",
        "tales of herding gods": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2024/10/tales-of-herding-gods-lucifer-donghua.webp",
        "mu shen ji": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2024/10/tales-of-herding-gods-lucifer-donghua.webp",
        "lingwu": "https://i0.wp.com/luciferdonghua.in/wp-content/uploads/2024/07/lingwu-continent-2024-luifer-donghua.webp",
        "magic chef": "https://i1.wp.com/luciferdonghua.in/wp-content/uploads/2021/12/the-magic-chef-of-ice-and-fire-LUCIFER-DONGHUA.webp",
        "empyrean xuan emperor": "https://i2.wp.com/luciferdonghua.in/wp-content/uploads/2022/05/the-success-of-empyrean-xuan-emperor-season-2-lucifer-donghua.webp",
        "leveling up in a fantasy world": "https://i1.wp.com/luciferdonghua.in/wp-content/uploads/2022/10/leveling-up-in-a-fantasy-world-lucifer-donghua.webp",
        "supreme lord of galaxy": "https://i2.wp.com/luciferdonghua.in/wp-content/uploads/2022/04/supreme-lord-of-galaxy-season-2-lucifer-donghua.webp",
        "myriad realms supreme": "https://i3.wp.com/luciferdonghua.in/wp-content/uploads/2022/11/myriad-realms-supreme-luicfer-donghua.webp"
    };

    const getSeriesKey = (title) => {
        if (!title) return '';
        return title.toLowerCase()
            .replace(/indonesia.*/g, '')
            .replace(/english.*/g, '')
            .replace(/subtitle.*/g, '')
            .replace(/episode.*/g, '')
            .replace(/ep\s*\d.*/g, '')
            .replace(/\[[^\]]+\]/g, '')
            .replace(/\([^\)]+\)/g, '')
            .replace(/season\s*\d+/g, '')
            .replace(/[^\w\s]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    };

    // First pass: collect clean high-definition thumbnails per source
    allVideos.forEach(v => {
        if (v.thumbnail && v.thumbnail !== 'logo.png') {
            const key = getSeriesKey(v.title);
            if (key) {
                const fixed = fixThumbnailUrl(v.thumbnail);
                if (v.link && v.link.includes('luciferdonghua')) {
                    if (!cleanThumbsLucifer[key] || fixed.includes('luciferdonghua')) {
                        cleanThumbsLucifer[key] = fixed;
                    }
                } else {
                    if (!cleanThumbsAnimexin[key] || fixed.includes('jsdelivr')) {
                        cleanThumbsAnimexin[key] = fixed;
                    }
                }
            }
        }
    });

    // Second pass: assign thumbnails and normalize titles strictly based on source
    allVideos.forEach(v => {
        if (v.title) {
            v.title = v.title.replace(/[\u2019’]|â\u0080\u0099|â|\?\?/g, "'");
            if (v.title.toLowerCase().includes('beyond time')) {
                v.title = v.title.replace(/Beyond Time[^\s]+s Gaze/i, "Beyond Time's Gaze");
            }
        }
        
        const key = getSeriesKey(v.title);
        const titleLower = (v.title || '').toLowerCase();
        const isLucifer = v.link && v.link.includes('luciferdonghua');
        
        if (isLucifer) {
            // Lucifer Donghua source handling
            if (v.thumbnail && (v.thumbnail.startsWith('thumbnails/') || v.thumbnail.includes('luciferdonghua') || v.thumbnail.includes('wp.com'))) {
                v.thumbnail = fixThumbnailUrl(v.thumbnail);
            } else if (key && cleanThumbsLucifer[key]) {
                v.thumbnail = cleanThumbsLucifer[key];
            } else {
                let matched = false;
                for (const [k, imgUrl] of Object.entries(luciferFallbackMap)) {
                    if (titleLower.includes(k)) {
                        v.thumbnail = imgUrl;
                        matched = true;
                        break;
                    }
                }
                if (!matched) {
                    v.thumbnail = v.thumbnail ? fixThumbnailUrl(v.thumbnail) : 'logo.png';
                }
            }
        } else {
            // Animexin source handling
            if (v.thumbnail && (v.thumbnail.includes('thumbnails/') || v.thumbnail.includes('jsdelivr') || v.thumbnail.includes('animexin'))) {
                v.thumbnail = fixThumbnailUrl(v.thumbnail);
            } else if (key && cleanThumbsAnimexin[key]) {
                v.thumbnail = cleanThumbsAnimexin[key];
            } else {
                let matched = false;
                for (const [k, img] of Object.entries(animexinFallbackMap)) {
                    if (titleLower.includes(k)) {
                        v.thumbnail = 'thumbnails/' + img;
                        matched = true;
                        break;
                    }
                }
                if (!matched) {
                    v.thumbnail = v.thumbnail ? fixThumbnailUrl(v.thumbnail) : 'logo.png';
                }
            }
        }
        
        v._timestamp = v.pubDate ? (Date.parse(v.pubDate) || 0) : 0;
    });
}

// Load catalog data from local catalog.json (Prefetched + 5-min CDN/Browser Cache)
async function loadDatabase() {
    try {
        const bucket = window.__FA_CACHE_BUCKET || Math.floor(Date.now() / 300000);
        const prefetched = window.__FA_DONGHUA_FETCH;
        window.__FA_DONGHUA_FETCH = null;
        const response = prefetched ? await prefetched : await fetch('catalog.json?v=' + bucket);
        if (!response.ok) {
            // Fallback to videos.json if catalog.json is missing
            return await loadDatabaseFallback();
        }
        allVideos = await response.json();
        
        // Normalize and clean up thumbnails
        normalizeThumbnails();
        
        allVideos.sort((a, b) => b._timestamp - a._timestamp);
        
        // Update database count
        if (dbCount) {
            dbCount.textContent = isAnimeCatalogLoaded ? `${allVideos.length} Donghua | ${allAnimeVideos.length} Anime` : `${allVideos.length} Synced Videos`;
        }

        // Render Popular Today carousel
        renderPopularCarousel();
        renderHeroSpotlight();

        // Setup daily schedule buttons
        setupScheduleButtons();
        
        // Extract filter tags
        generateFilterTags();
        
        // Populate navigation drawer accordions (Genres and Donghuas)
        populateDrawerAccordions();
        
        // Render initial UI
        rebuildSearchIndex();
        applyInitialUrlSearch();
        applyFiltersAndSearch();
        
        // Handle initial hash routing immediately for Donghua
        handleHashRoute();
    } catch (error) {
        console.error('Failed to load catalog database, falling back:', error);
        await loadDatabaseFallback();
    }
}

async function loadDatabaseFallback() {
    try {
        const response = await fetch('videos.json?v=' + Date.now(), {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache'
            }
        });
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        allVideos = await response.json();
        
        // Normalize and clean up thumbnails
        normalizeThumbnails();
        
        allVideos.sort((a, b) => b._timestamp - a._timestamp);
        dbCount.textContent = `${allVideos.length} Synced Videos`;
        renderPopularCarousel();
        renderHeroSpotlight();
        setupScheduleButtons();
        generateFilterTags();
        populateDrawerAccordions();
        rebuildSearchIndex();
        applyInitialUrlSearch();
        applyFiltersAndSearch();
        handleHashRoute();
        loadAnimeDatabase();
        fullVideoDetails = allVideos;
        isFullDetailsLoaded = true;
    } catch (err) {
        catalogGrid.innerHTML = `
            <div class="loading-state">
                <p style="color: var(--danger)">❌ Failed to load local database.</p>
                <p style="font-size: 0.9rem">Run the Sync Hub to scrape initial videos from animexin.dev.</p>
            </div>
        `;
    }
}



// Generate category tags from the video list dynamically
function generateFilterTags() {

    // Build a set of all base series names to exclude them from main category badges
    const seriesNamesSet = new Set();
    allVideos.forEach(v => {
        const sName = getSeriesName(v.title);
        if (sName) {
            const decodedName = decodeHTMLEntities(sName).trim().toLowerCase();
            seriesNamesSet.add(decodedName);
        }
    });

    const categoriesSet = new Set();
    const REAL_GENRES = new Set([
        'action', 'adventure', 'comedy', 'cultivation', 'demon', 'demon hunter', 
        'donghua', 'drama', 'fantasy', 'game', 'historical', 'isekai', 'magic', 
        'martial arts', 'movie', 'mystery', 'ona', 'ova', 'reincarnation', 
        'romance', 'school', 'sci-fi', 'supernatural', 'special', 'slice of life', 
        'thriller', 'mecha', 'military', 'music', 'system', 'xianxia', 
        'xuanhuan', 'harem'
    ]);

    // Helper to format string to Title Case (e.g. "martial arts" -> "Martial Arts")
    const toTitleCase = (str) => {
        if (!str) return '';
        return str.split(' ').map(word => {
            if (!word) return '';
            return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
        }).join(' ');
    };

    allVideos.forEach(v => {
        if (v.categories && Array.isArray(v.categories)) {
            v.categories.forEach(c => {
                if (c && typeof c === 'string' && c.trim().length > 0) {
                    const decodedTag = decodeHTMLEntities(c).trim();
                    const decodedTagLower = decodedTag.toLowerCase();
                    
                    // Keep tags clean and whitelist actual genres
                    if (decodedTag.length < 25 && 
                        !decodedTag.includes('Episode') && 
                        !decodedTag.includes('Subtitle') &&
                        REAL_GENRES.has(decodedTagLower)) {
                        categoriesSet.add(toTitleCase(decodedTag));
                    }
                }
            });
        }
    });

    const categories = ['All', ...Array.from(categoriesSet).sort()];
    
    genreFilters.innerHTML = '';
    categories.forEach(genre => {
        const badge = document.createElement('button');
        badge.className = `filter-badge ${genre === activeFilter ? 'active' : ''}`;
        badge.textContent = genre;
        badge.addEventListener('click', () => {
            document.querySelectorAll('.filter-badge').forEach(b => b.classList.remove('active'));
            badge.classList.add('active');
            activeFilter = genre;
            applyFiltersAndSearch();
        });
        genreFilters.appendChild(badge);
    });
}

// ============================================================
// Search Engine v2: Normalization, Aliases, Typo Tolerance, Instant Autocomplete
// ============================================================
const SEARCH_ALIASES = {
    'jjk': 'jujutsu kaisen',
    'aot': 'attack on titan shingeki no kyojin',
    'snk': 'shingeki no kyojin attack on titan',
    'kny': 'kimetsu no yaiba demon slayer',
    'kimetsu': 'demon slayer',
    'mha': 'my hero academia boku no hero academia',
    'bnha': 'boku no hero academia my hero academia',
    'sao': 'sword art online',
    'opm': 'one punch man',
    'btth': 'battle through the heavens doupo cangqiong',
    'tybw': 'thousand year blood war bleach',
    'csm': 'chainsaw man',
    'hxh': 'hunter x hunter',
    'fmab': 'fullmetal alchemist brotherhood',
    'fma': 'fullmetal alchemist',
    'dbs': 'dragon ball super',
    'dbz': 'dragon ball z',
    'tgcf': 'heaven official blessing tianguan cifu',
    'mdzs': 'grandmaster of demonic cultivation mo dao zu shi',
    'rmji': 'a record of a mortals journey to immortality',
    'slime': 'that time i got reincarnated as a slime tensura',
    'tensura': 'that time i got reincarnated as a slime',
    'rezero': 're zero starting life in another world',
    'danmachi': 'is it wrong to try to pick up girls in a dungeon',
    'konosuba': 'gods blessing on this wonderful world konosuba',
    'frieren': 'sousou no frieren beyond journeys end',
    'your name': 'kimi no na wa your name',
    'kimi no na wa': 'your name kimi no na wa',
    'silent voice': 'koe no katachi a silent voice',
    'koe no katachi': 'a silent voice koe no katachi',
    'solo levelling': 'solo leveling',
    'bleach': 'bleach thousand year blood war',
    'soul land': 'douluo dalu soul land',
    'douluo dalu': 'soul land douluo dalu',
    'swallowed star': 'tunshi xingkong swallowed star',
    'renegade immortal': 'xian ni renegade immortal',
    'perfect world': 'wanmei shijie perfect world',
    'boruto': 'boruto naruto next generations',
    'parasyte': 'parasyte the maxim kiseijuu',
    'kiseijuu': 'parasyte the maxim kiseijuu',
    'fate': 'fate zero fate stay night heavens feel strange fake',
    'fsn': 'fate stay night',
    'yyh': 'yu yu hakusho',
    'ansatsu': 'assassination classroom'
};

const POPULAR_SEARCH_CHIPS = [
    'Solo Leveling',
    'Bleach',
    'Swallowed Star',
    'Battle Through the Heavens',
    'Jujutsu Kaisen',
    'Demon Slayer',
    'Your Name',
    'Movie'
];

const RECENT_SEARCHES_KEY = 'fa_recent_searches_v1';
let searchSeriesIndex = [];
let searchFilterDebounceTimer = null;
let searchSuggestDebounceTimer = null;
let lastCrossCatalogMatchCount = 0;
let activeSuggestionIndex = -1;
let currentSuggestionItems = [];
let initialUrlSearchApplied = false;

function normalizeSearchText(str) {
    if (!str) return '';
    return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/levelling/g, 'leveling')
        .replace(/['’`]/g, '')
        .replace(/[^a-z0-9\s]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function expandSearchQueryText(normalized) {
    if (!normalized) return '';
    let expanded = normalized;
    if (SEARCH_ALIASES[normalized]) {
        expanded = `${normalized} ${SEARCH_ALIASES[normalized]}`;
    } else {
        const tokens = normalized.split(' ');
        const additions = [];
        tokens.forEach(tok => {
            if (SEARCH_ALIASES[tok]) additions.push(SEARCH_ALIASES[tok]);
        });
        if (additions.length > 0) expanded = `${normalized} ${additions.join(' ')}`;
    }
    return expanded;
}

function parseSearchQuery(rawQuery) {
    const raw = (rawQuery || '').trim();
    const normRaw = normalizeSearchText(raw);
    if (!normRaw) return { raw: '', norm: '', textNorm: '', tokens: [], expandedTokens: [], targetEp: null };

    // Extract explicit episode intent e.g. "bleach ep 12", "swallowed star episode 250", "solo leveling 5"
    let targetEp = null;
    let stripped = normRaw;
    const epExplicit = stripped.match(/(?:^|\s)(?:ep|episode)\s*0*(\d{1,4})(?:\s|$)/i);
    if (epExplicit) {
        targetEp = parseInt(epExplicit[1], 10);
        stripped = stripped.replace(epExplicit[0], ' ').replace(/\s+/g, ' ').trim();
    } else {
        const trailingNum = stripped.match(/^(.+?)\s+0*(\d{1,4})$/);
        // Avoid stripping sequel numbers on pure short titles when > 1 token unless clearly an episode index
        if (trailingNum && trailingNum[1].length >= 4 && parseInt(trailingNum[2], 10) <= 2000) {
            const candNum = parseInt(trailingNum[2], 10);
            if (candNum >= 1 && !/^(19|20)\d\d$/.test(trailingNum[2])) {
                targetEp = candNum;
                stripped = trailingNum[1].trim();
            }
        }
    }

    const baseText = stripped || normRaw;
    const aliasMapped = SEARCH_ALIASES[baseText] || '';
    const tokens = baseText.split(' ').filter(t => t.length > 0);
    const expandedStr = expandSearchQueryText(baseText);
    const expandedTokens = Array.from(new Set(expandedStr.split(' ').filter(t => t.length > 0)));
    return {
        raw,
        norm: normRaw,
        textNorm: aliasMapped ? normalizeSearchText(aliasMapped) : baseText,
        hasAlias: !!aliasMapped,
        tokens,
        expandedTokens,
        targetEp
    };
}

function boundedLevenshtein(a, b, maxDist = 2) {
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    if (la === 0) return lb;
    if (lb === 0) return la;

    let prev = new Array(lb + 1);
    let curr = new Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;

    for (let i = 1; i <= la; i++) {
        curr[0] = i;
        let rowMin = curr[0];
        const ca = a.charCodeAt(i - 1);
        for (let j = 1; j <= lb; j++) {
            const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
            const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
            curr[j] = val;
            if (val < rowMin) rowMin = val;
        }
        if (rowMin > maxDist) return maxDist + 1;
        const tmp = prev;
        prev = curr;
        curr = tmp;
    }
    return prev[lb];
}

function buildSearchHaystackForEpisode(video) {
    if (video._searchCache) return video._searchCache;
    const titleNorm = normalizeSearchText(video.title || '');
    const seriesNorm = normalizeSearchText(video.series || (!video._isAnime ? getSeriesName(video.title || '') : ''));
    const catsNorm = Array.isArray(video.categories) ? normalizeSearchText(video.categories.join(' ')) : '';
    const descNorm = video.description ? normalizeSearchText(video.description).slice(0, 260) : '';
    const slugNorm = video.seriesSlug ? normalizeSearchText(video.seriesSlug.replace(/-/g, ' ')) : '';
    const combined = `${titleNorm} ${seriesNorm} ${catsNorm} ${slugNorm} ${descNorm}`.trim();
    const wordSet = new Set(combined.split(' ').filter(w => w.length >= 2));
    const epNum = video._isAnime ? (video.epNum || 0) : getEpisodeNumber(video.title || '');
    video._searchCache = { titleNorm, seriesNorm, catsNorm, slugNorm, descNorm, combined, wordSet, epNum };
    return video._searchCache;
}

function rebuildSearchIndex() {
    const seriesMap = {};
    const combinedPool = [...(allVideos || []), ...(allAnimeVideos || [])];
    combinedPool.forEach(v => {
        buildSearchHaystackForEpisode(v);
        const sName = v._isAnime ? (v.series || getSeriesName(v.title)) : getSeriesName(v.title);
        if (!sName) return;
        const decodedName = decodeHTMLEntities(sName).trim();
        if (!decodedName) return;
        const key = v._isAnime && v.seriesSlug ? `anime:${v.seriesSlug}` : `donghua:${decodedName.toLowerCase()}`;
        if (!seriesMap[key]) {
            seriesMap[key] = {
                key,
                name: decodedName,
                seriesSlug: v.seriesSlug || '',
                _isAnime: !!v._isAnime,
                isMovie: Array.isArray(v.categories) && v.categories.some(c => String(c).toLowerCase() === 'movie'),
                thumbnail: v.thumbnail || 'logo.png',
                pubDate: v.pubDate,
                _timestamp: v._timestamp || 0,
                categories: Array.isArray(v.categories) ? v.categories : [],
                episodes: [],
                latestEp: v,
                titleNorm: normalizeSearchText(decodedName),
                catsNorm: '',
                searchNorm: '',
                wordSet: null
            };
        }
        const entry = seriesMap[key];
        entry.episodes.push(v);
        if ((v._timestamp || 0) >= entry._timestamp) {
            if (v.thumbnail) entry.thumbnail = v.thumbnail;
            entry.pubDate = v.pubDate;
            entry._timestamp = v._timestamp || 0;
            entry.latestEp = v;
        }
    });

    searchSeriesIndex = Object.values(seriesMap).map(s => {
        const catsNorm = normalizeSearchText(s.categories.join(' '));
        const slugNorm = s.seriesSlug ? normalizeSearchText(s.seriesSlug.replace(/-/g, ' ')) : '';
        const extraAliases = Object.entries(SEARCH_ALIASES)
            .filter(([k, val]) => s.titleNorm.includes(k) || normalizeSearchText(val).split(' ').every(w => s.titleNorm.includes(w)))
            .map(([k]) => k)
            .join(' ');
        const searchNorm = `${s.titleNorm} ${catsNorm} ${slugNorm} ${extraAliases}`.trim();
        s.catsNorm = catsNorm;
        s.searchNorm = searchNorm;
        s.wordSet = new Set(searchNorm.split(' ').filter(w => w.length >= 2));
        return s;
    });
}

function tokenMatchesFuzzy(token, haystackText, wordSet) {
    if (haystackText.includes(token)) return 2; // direct substring/prefix match
    if (token.length < 4 || !wordSet) return 0;
    const maxDist = token.length >= 7 ? 2 : 1;
    for (const w of wordSet) {
        if (Math.abs(w.length - token.length) > maxDist) continue;
        if (boundedLevenshtein(token, w, maxDist) <= maxDist) return 1;
    }
    return 0;
}

function scoreNormalizedTarget(titleNorm, haystackText, wordSet, epNum, parsed) {
    if (!parsed || !parsed.norm) return 0;
    let score = 0;

    // 1. Phrase / alias / exact title checks
    const primaryQuery = parsed.hasAlias ? parsed.textNorm : (parsed.textNorm || parsed.norm);
    if (titleNorm === primaryQuery || titleNorm === parsed.norm) {
        score += 300;
    } else if (titleNorm.startsWith(primaryQuery) || (parsed.tokens.length >= 1 && titleNorm.startsWith(parsed.tokens.join(' ')))) {
        score += 210;
    } else if (titleNorm.includes(primaryQuery) || (parsed.tokens.length > 0 && titleNorm.includes(parsed.tokens.join(' ')))) {
        score += 150;
    } else if (haystackText.includes(primaryQuery)) {
        score += 95;
    }

    // 2. Multi-word token matching (with alias expansion + fuzzy typo tolerance)
    let strictMatches = 0;
    let fuzzyMatches = 0;
    const queryTokens = parsed.hasAlias
        ? parsed.textNorm.split(' ').filter(t => t.length > 1)
        : parsed.tokens.filter(t => t.length >= 1);

    for (const tok of queryTokens) {
        if (titleNorm.includes(tok)) {
            strictMatches++;
            score += 32;
        } else {
            const matchType = tokenMatchesFuzzy(tok, haystackText, wordSet);
            if (matchType === 2) {
                strictMatches++;
                score += 20;
            } else if (matchType === 1) {
                fuzzyMatches++;
                score += 12;
            }
        }
    }

    const totalToks = queryTokens.length;
    if (totalToks > 0) {
        const covered = strictMatches + fuzzyMatches;
        // Reject when too few tokens match unless an alias phrase already matched
        if (covered === 0 && score < 90) return 0;
        if (totalToks >= 2 && covered < Math.ceil(totalToks * 0.6) && score < 120) return 0;
        if (covered === totalToks) score += 70;
    }

    // 3. Episode number boost if user included an episode number in query
    if (parsed.targetEp !== null) {
        if (epNum === parsed.targetEp) score += 260;
        else if (String(epNum).startsWith(String(parsed.targetEp))) score += 35;
    }

    return score;
}

function getSearchScore(video, keywordOrParsed) {
    const parsed = typeof keywordOrParsed === 'string' ? parseSearchQuery(keywordOrParsed) : keywordOrParsed;
    if (!parsed || !parsed.norm) return 0;
    const h = buildSearchHaystackForEpisode(video);
    return scoreNormalizedTarget(h.titleNorm, h.combined, h.wordSet, h.epNum, parsed);
}

function getSeriesSearchScore(seriesObj, parsed) {
    if (!parsed || !parsed.norm) return 0;
    const titleNorm = seriesObj.titleNorm || normalizeSearchText(seriesObj.name || '');
    const haystack = seriesObj.searchNorm || `${titleNorm} ${normalizeSearchText((seriesObj.categories || []).join(' '))}`;
    const wordSet = seriesObj.wordSet || new Set(haystack.split(' ').filter(w => w.length >= 2));
    return scoreNormalizedTarget(titleNorm, haystack, wordSet, null, parsed);
}

function getSpellingSuggestion(rawQuery) {
    const parsed = parseSearchQuery(rawQuery);
    if (!parsed.norm || parsed.norm.length < 3) return null;
    if (SEARCH_ALIASES[parsed.norm]) return null;
    if (!searchSeriesIndex || searchSeriesIndex.length === 0) rebuildSearchIndex();

    let bestSeries = null;
    let bestDist = Infinity;
    const q = parsed.textNorm || parsed.norm;

    for (const s of searchSeriesIndex) {
        const words = s.titleNorm.split(' ');
        // Compare against full title prefix or individual distinctive words
        const dFull = boundedLevenshtein(q, s.titleNorm.slice(0, Math.max(q.length + 2, 10)), 3);
        if (dFull <= 2 && dFull < bestDist) {
            bestDist = dFull;
            bestSeries = s.name;
        }
        if (parsed.tokens.length === 1 && q.length >= 4) {
            for (const w of words) {
                if (w.length < 4) continue;
                const dw = boundedLevenshtein(q, w, 2);
                if (dw <= 2 && dw < bestDist) {
                    bestDist = dw;
                    bestSeries = s.name;
                }
            }
        }
    }
    return bestSeries;
}

function getRecentSearches() {
    try {
        const raw = safeLocalStorage.getItem(RECENT_SEARCHES_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
    } catch (e) {
        return [];
    }
}

function saveRecentSearch(term) {
    const clean = (term || '').trim();
    if (!clean || clean.length < 2) return;
    let list = getRecentSearches().filter(x => x.toLowerCase() !== clean.toLowerCase());
    list.unshift(clean);
    list = list.slice(0, 6);
    safeLocalStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list));
}

function escapeHtmlSafe(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function highlightSearchMatches(text, parsed) {
    const safe = escapeHtmlSafe(text);
    if (!parsed || !parsed.tokens || parsed.tokens.length === 0) return safe;
    const validToks = parsed.tokens.filter(t => t.length >= 2).slice(0, 5);
    if (validToks.length === 0) return safe;
    try {
        const pattern = new RegExp(`(${validToks.map(escapeRegExp).join('|')})`, 'gi');
        return safe.replace(pattern, '<mark>$1</mark>');
    } catch (e) {
        return safe;
    }
}

function updateSearchBoxControlsUI() {
    const clearBtn = document.getElementById('search-clear-btn');
    const kbd = document.getElementById('search-kbd');
    const hasText = !!(searchInput && searchInput.value.trim().length > 0);
    if (clearBtn) clearBtn.style.display = hasText ? 'inline-flex' : 'none';
    if (kbd) kbd.style.display = hasText ? 'none' : '';
}

function closeSearchSuggestions() {
    const box = document.getElementById('search-suggestions');
    if (box) box.style.display = 'none';
    if (searchInput) searchInput.setAttribute('aria-expanded', 'false');
    activeSuggestionIndex = -1;
}

function openSeriesOrEpisodeFromSuggestion(item) {
    closeSearchSuggestions();
    if (item.type === 'chip') {
        searchInput.value = item.value;
        saveRecentSearch(item.value);
        updateSearchBoxControlsUI();
        if (window.location.hash.startsWith('#watch')) {
            window.location.hash = '';
            hideWatchView();
        }
        applyFiltersAndSearch();
        scrollToCatalogQuick();
        return;
    }
    if (item.type === 'all') {
        saveRecentSearch(searchInput.value.trim());
        activeSourceFilter = 'all';
        updateSourcePillsUI('all');
        currentView = 'episodes';
        if (sortContainer) sortContainer.style.display = 'none';
        if (window.location.hash.startsWith('#watch')) {
            window.location.hash = '';
            hideWatchView();
        }
        applyFiltersAndSearch();
        scrollToCatalogQuick();
        return;
    }
    if (item.type === 'episode' && item.video) {
        saveRecentSearch(searchInput.value.trim());
        window.location.hash = getVideoHashUrl(item.video);
        return;
    }
    if (item.type === 'series' && item.series) {
        saveRecentSearch(item.series.name);
        if (item.series._isAnime && item.series.latestEp) {
            window.location.hash = getVideoHashUrl(item.series.latestEp);
        } else {
            searchInput.value = item.series.name;
            updateSearchBoxControlsUI();
            activeSourceFilter = 'all';
            updateSourcePillsUI('all');
            currentView = 'episodes';
            if (window.location.hash.startsWith('#watch')) {
                window.location.hash = '';
                hideWatchView();
            }
            applyFiltersAndSearch();
            scrollToCatalogQuick();
        }
    }
}

function scrollToCatalogQuick() {
    const catalogSection = document.getElementById('catalog-section');
    if (catalogSection) {
        const header = document.querySelector('.header');
        const headerHeight = header ? header.offsetHeight : 80;
        const offset = catalogSection.getBoundingClientRect().top + window.pageYOffset - headerHeight - 15;
        window.scrollTo({ top: offset, behavior: 'smooth' });
    }
}

function renderSearchSuggestions(rawQuery) {
    const container = document.getElementById('search-suggestions');
    if (!container) return;

    if (!searchSeriesIndex || searchSeriesIndex.length === 0) {
        rebuildSearchIndex();
    }

    const q = (rawQuery || '').trim();
    currentSuggestionItems = [];
    activeSuggestionIndex = -1;

    if (!q) {
        const recent = getRecentSearches();
        let html = '';
        if (recent.length > 0) {
            html += `<div class="search-sug-header"><span>Recent Searches</span><button type="button" class="search-sug-clear-recent" id="clear-recent-searches-btn">Clear</button></div>`;
            html += `<div class="search-sug-chips">` + recent.map(r =>
                `<button type="button" class="search-chip" data-chip="${escapeHtmlSafe(r)}">${escapeHtmlSafe(r)}</button>`
            ).join('') + `</div>`;
        }
        html += `<div class="search-sug-header"><span>Popular &amp; Quick Jumps</span></div>`;
        html += `<div class="search-sug-chips">` + POPULAR_SEARCH_CHIPS.map(p =>
            `<button type="button" class="search-chip" data-chip="${escapeHtmlSafe(p)}">${escapeHtmlSafe(p)}</button>`
        ).join('') + `</div>`;

        container.innerHTML = html;
        container.style.display = 'block';
        if (searchInput) searchInput.setAttribute('aria-expanded', 'true');

        const clearRecentBtn = container.querySelector('#clear-recent-searches-btn');
        if (clearRecentBtn) {
            clearRecentBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                safeLocalStorage.setItem(RECENT_SEARCHES_KEY, '[]');
                renderSearchSuggestions('');
            });
        }
        container.querySelectorAll('.search-chip').forEach(btn => {
            btn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                openSeriesOrEpisodeFromSuggestion({ type: 'chip', value: btn.dataset.chip });
            });
        });
        return;
    }

    const parsed = parseSearchQuery(q);
    const seriesMatches = searchSeriesIndex
        .map(s => ({ series: s, score: getSeriesSearchScore(s, parsed) }))
        .filter(x => x.score > 0)
        .sort((a, b) => (b.score - a.score) || ((b.series._timestamp || 0) - (a.series._timestamp || 0)))
        .slice(0, 6);

    const combinedEpisodes = [...(allVideos || []), ...(allAnimeVideos || [])];
    const epScored = combinedEpisodes
        .map(v => ({ video: v, score: getSearchScore(v, parsed) }))
        .filter(x => x.score > 0)
        .sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return (b.video._timestamp || 0) - (a.video._timestamp || 0);
        });

    const topEpisodes = epScored.slice(0, parsed.targetEp !== null ? 5 : 4);

    if (seriesMatches.length === 0 && topEpisodes.length === 0) {
        const spellHint = getSpellingSuggestion(q);
        let emptyHtml = `<div class="search-sug-header"><span>No instant matches for "${escapeHtmlSafe(q)}"</span></div>`;
        if (spellHint) {
            emptyHtml += `<div class="search-sug-chips"><button type="button" class="search-chip" data-chip="${escapeHtmlSafe(spellHint)}">Did you mean: ${escapeHtmlSafe(spellHint)}?</button></div>`;
        }
        container.innerHTML = emptyHtml;
        container.style.display = 'block';
        if (searchInput) searchInput.setAttribute('aria-expanded', 'true');
        container.querySelectorAll('.search-chip').forEach(btn => {
            btn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                openSeriesOrEpisodeFromSuggestion({ type: 'chip', value: btn.dataset.chip });
            });
        });
        return;
    }

    let html = '';
    if (seriesMatches.length > 0) {
        html += `<div class="search-sug-header"><span>Matching Series &amp; Movies</span><span>${seriesMatches.length}</span></div>`;
        seriesMatches.forEach(({ series }) => {
            const idx = currentSuggestionItems.length;
            currentSuggestionItems.push({ type: 'series', series });
            const badgeClass = series.isMovie ? 'movie' : (series._isAnime ? 'anime' : 'donghua');
            const badgeText = series.isMovie ? 'MOVIE' : (series._isAnime ? 'ANIME' : 'DONGHUA');
            const epLabel = series.episodes.length > 1 ? `${series.episodes.length} Episodes` : '1 Episode / Movie';
            html += `
                <div class="search-sug-item" data-sug-idx="${idx}" role="option">
                    <img class="search-sug-thumb" src="${escapeHtmlSafe(series.thumbnail || 'logo.png')}" data-series-slug="${escapeHtmlSafe(series.seriesSlug || '')}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${escapeHtmlSafe(series.name)}">
                    <div class="search-sug-info">
                        <div class="search-sug-title">${highlightSearchMatches(series.name, parsed)}</div>
                        <div class="search-sug-meta">
                            <span class="search-sug-badge ${badgeClass}">${badgeText}</span>
                            <span>${epLabel}</span>
                        </div>
                    </div>
                </div>
            `;
        });
    }

    if (topEpisodes.length > 0) {
        html += `<div class="search-sug-header"><span>${parsed.targetEp !== null ? `Episode ${parsed.targetEp} Matches` : 'Direct Episodes'}</span><span>${epScored.length} total</span></div>`;
        topEpisodes.forEach(({ video }) => {
            const idx = currentSuggestionItems.length;
            currentSuggestionItems.push({ type: 'episode', video });
            const cleanTitle = sanitizeTitle(video.title);
            const badgeClass = video._isAnime ? 'anime' : 'donghua';
            const badgeText = video._isAnime ? 'ANIME' : 'DONGHUA';
            const epTag = video._isAnime && video.epNum ? `Ep ${video.epNum}` : extractEpisodeText(video.title);
            html += `
                <div class="search-sug-item" data-sug-idx="${idx}" role="option">
                    <img class="search-sug-thumb" src="${escapeHtmlSafe(video.thumbnail || 'logo.png')}" data-series-slug="${escapeHtmlSafe(video.seriesSlug || '')}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${escapeHtmlSafe(cleanTitle)}">
                    <div class="search-sug-info">
                        <div class="search-sug-title">${highlightSearchMatches(cleanTitle, parsed)}</div>
                        <div class="search-sug-meta">
                            <span class="search-sug-badge ${badgeClass}">${badgeText}</span>
                            <span>${escapeHtmlSafe(epTag)}</span>
                            <span>${escapeHtmlSafe(formatDate(video.pubDate))}</span>
                        </div>
                    </div>
                </div>
            `;
        });
    }

    const footerIdx = currentSuggestionItems.length;
    currentSuggestionItems.push({ type: 'all' });
    html += `<div class="search-sug-footer search-sug-item" data-sug-idx="${footerIdx}" role="option"><span>View all ${epScored.length} episode results for "${escapeHtmlSafe(q)}"</span><span>Enter &crarr;</span></div>`;

    container.innerHTML = html;
    container.style.display = 'block';
    if (searchInput) searchInput.setAttribute('aria-expanded', 'true');

    container.querySelectorAll('.search-sug-item').forEach(el => {
        el.addEventListener('mousedown', (e) => {
            e.preventDefault();
            const i = parseInt(el.dataset.sugIdx, 10);
            if (!isNaN(i) && currentSuggestionItems[i]) {
                openSeriesOrEpisodeFromSuggestion(currentSuggestionItems[i]);
            }
        });
    });
}

function handleSearchInputDebounced() {
    updateSearchBoxControlsUI();
    const val = searchInput ? searchInput.value : '';
    clearTimeout(searchSuggestDebounceTimer);
    searchSuggestDebounceTimer = setTimeout(() => {
        renderSearchSuggestions(val);
    }, 45);

    clearTimeout(searchFilterDebounceTimer);
    searchFilterDebounceTimer = setTimeout(() => {
        applyFiltersAndSearch();
    }, 115);
}

function applyInitialUrlSearch() {
    if (initialUrlSearchApplied || !searchInput) return;
    initialUrlSearchApplied = true;
    try {
        const params = new URLSearchParams(window.location.search);
        const q = (params.get('q') || '').trim();
        if (q) {
            searchInput.value = q;
            updateSearchBoxControlsUI();
            activeSourceFilter = 'all';
            updateSourcePillsUI('all');
        }
    } catch (e) {}
}

// Apply searches and filter badges
function applyFiltersAndSearch() {
    currentPage = 1;
    updateSearchBoxControlsUI();
    if (currentView === 'anime') {
        applyFiltersAndSearchAnime();
    } else {
        applyFiltersAndSearchEpisodes();
    }
}

function getActiveEpisodePool(ignoreSourceFilterForFavorites = true) {
    if (ignoreSourceFilterForFavorites && (activeNavFilter === 'Favorites' || activeNavFilter === 'History')) {
        return [...allVideos, ...allAnimeVideos];
    }
    if (activeSourceFilter === 'donghua') return allVideos;
    if (activeSourceFilter === 'anime') return allAnimeVideos;
    return [...allVideos, ...allAnimeVideos];
}

function getVideoHashUrl(video) {
    if (video && video._isAnime && video.seriesSlug) {
        return `#watch?anime=${encodeURIComponent(video.seriesSlug)}&ep=${video.epNum || 0}`;
    }
    const idx = allVideos.indexOf(video);
    return `#watch?idx=${idx}`;
}

function updateSourcePillsUI(source) {
    document.querySelectorAll('.source-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.source === source);
    });
}

function applyFiltersAndSearchEpisodes() {
    const rawKeyword = searchInput ? searchInput.value.trim() : '';
    const parsed = parseSearchQuery(rawKeyword);
    const hasQuery = !!parsed.norm;
    const pool = getActiveEpisodePool(true);
    lastCrossCatalogMatchCount = 0;

    filteredVideos = pool.filter(video => {
        const matchesSearch = !hasQuery || getSearchScore(video, parsed) > 0;
        const matchesCategory = activeFilter === 'All' ||
                                (video.categories && video.categories.some(c => typeof c === 'string' && c.toLowerCase() === activeFilter.toLowerCase()));

        let matchesNavFilter = true;
        if (activeNavFilter === 'Favorites') {
            matchesNavFilter = userFavorites.includes(video.link);
        } else if (activeNavFilter === 'History') {
            matchesNavFilter = userWatched.includes(video.link);
        }

        let matchesDay = true;
        if (activeScheduleDay) {
            if (video.pubDate) {
                const dateObj = new Date(video.pubDate);
                if (!isNaN(dateObj.getTime())) {
                    const daysMap = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                    matchesDay = (daysMap[dateObj.getDay()] === activeScheduleDay);
                } else {
                    matchesDay = false;
                }
            } else {
                matchesDay = false;
            }
        }

        return matchesSearch && matchesCategory && matchesDay && matchesNavFilter;
    });

    if (hasQuery && filteredVideos.length === 0 && activeSourceFilter !== 'all') {
        const bothPool = [...allVideos, ...allAnimeVideos];
        lastCrossCatalogMatchCount = bothPool.filter(v => getSearchScore(v, parsed) > 0).length;
    }

    if (catalogHeading && activeNavFilter === 'All') {
        if (hasQuery) {
            catalogHeading.textContent = `Search Results for "${rawKeyword}" (${filteredVideos.length})`;
        } else if (activeSourceFilter === 'donghua') {
            catalogHeading.textContent = 'Latest Donghua';
        } else if (activeSourceFilter === 'anime') {
            catalogHeading.textContent = 'Latest Anime (Sub & HD)';
        } else {
            catalogHeading.textContent = 'Latest Release';
        }
    }

    // Prevent backfilled anime episodes from flooding/scattering the Latest Release feed:
    // When browsing unsearched feed (not Favorites/History), keep only the latest episode per Anime series.
    if (!hasQuery && activeNavFilter === 'All' && !activeScheduleDay && activeFilter === 'All') {
        const sortedByTime = [...filteredVideos].sort((a, b) => (b._timestamp || 0) - (a._timestamp || 0));
        const seenAnimeSeries = new Set();
        filteredVideos = sortedByTime.filter(v => {
            if (!v._isAnime) return true;
            const sKey = v.seriesSlug || v.series || v.title;
            if (seenAnimeSeries.has(sKey)) return false;
            seenAnimeSeries.add(sKey);
            return true;
        });
    } else if (hasQuery) {
        // Rank by relevance (with target episode pinning + series grouping 1, 2, 3...)
        filteredVideos.sort((a, b) => {
            const rawScoreA = getSearchScore(a, parsed);
            const rawScoreB = getSearchScore(b, parsed);
            const bucketA = Math.floor(rawScoreA / 25);
            const bucketB = Math.floor(rawScoreB / 25);
            if (bucketB !== bucketA) return bucketB - bucketA;
            const serA = (a._isAnime ? (a.series || '') : getSeriesName(a.title || '')).toLowerCase();
            const serB = (b._isAnime ? (b.series || '') : getSeriesName(b.title || '')).toLowerCase();
            if (serA && serB && serA === serB) {
                const epA = a._isAnime ? (a.epNum || 0) : getEpisodeNumber(a.title);
                const epB = b._isAnime ? (b.epNum || 0) : getEpisodeNumber(b.title);
                if (epA !== epB) return epA - epB;
            }
            return (b._timestamp || 0) - (a._timestamp || 0);
        });
    } else {
        filteredVideos.sort((a, b) => (b._timestamp || 0) - (a._timestamp || 0));
    }

    renderCatalogGrid();
}

function applyFiltersAndSearchAnime() {
    const rawKeyword = searchInput ? searchInput.value.trim() : '';
    const parsed = parseSearchQuery(rawKeyword);
    const hasQuery = !!parsed.norm;
    lastCrossCatalogMatchCount = 0;

    // Group active source catalog by series name
    const sourcePool = activeSourceFilter === 'anime'
        ? allAnimeVideos
        : (activeSourceFilter === 'donghua' ? allVideos : [...allVideos, ...allAnimeVideos]);
    const seriesMap = {};
    sourcePool.forEach(v => {
        const sName = v._isAnime ? (v.series || getSeriesName(v.title)) : getSeriesName(v.title);
        if (sName) {
            const decodedName = decodeHTMLEntities(sName).trim();
            if (decodedName.length > 0) {
                const lowerName = decodedName.toLowerCase();
                const groupKey = v._isAnime && v.seriesSlug ? v.seriesSlug : lowerName;
                if (!seriesMap[groupKey]) {
                    seriesMap[groupKey] = {
                        name: decodedName,
                        seriesSlug: v.seriesSlug || '',
                        _isAnime: !!v._isAnime,
                        thumbnail: v.thumbnail,
                        pubDate: v.pubDate,
                        _timestamp: v._timestamp,
                        categories: v.categories || [],
                        episodes: [],
                        titleNorm: normalizeSearchText(decodedName)
                    };
                }
                if (v._timestamp > seriesMap[groupKey]._timestamp) {
                    if (v.thumbnail) seriesMap[groupKey].thumbnail = v.thumbnail;
                    seriesMap[groupKey].pubDate = v.pubDate;
                    seriesMap[groupKey]._timestamp = v._timestamp;
                }
                seriesMap[groupKey].episodes.push(v);
            }
        }
    });

    const allSeries = Object.values(seriesMap);

    filteredSeries = allSeries.filter(series => {
        const matchesSearch = !hasQuery || getSeriesSearchScore(series, parsed) > 0;
        const matchesCategory = activeFilter === 'All' ||
                                (series.categories && series.categories.includes(activeFilter));
        return matchesSearch && matchesCategory;
    });

    if (hasQuery && filteredSeries.length === 0 && activeSourceFilter !== 'all') {
        if (!searchSeriesIndex || searchSeriesIndex.length === 0) rebuildSearchIndex();
        lastCrossCatalogMatchCount = searchSeriesIndex.filter(s => getSeriesSearchScore(s, parsed) > 0).length;
    }

    if (catalogHeading && activeNavFilter === 'All') {
        if (hasQuery) {
            catalogHeading.textContent = `Series Results for "${rawKeyword}" (${filteredSeries.length})`;
        } else {
            catalogHeading.textContent = 'All Anime Series';
        }
    }

    // Sort
    if (hasQuery) {
        filteredSeries.sort((a, b) => {
            const sa = getSeriesSearchScore(a, parsed);
            const sb = getSeriesSearchScore(b, parsed);
            if (sb !== sa) return sb - sa;
            return (b._timestamp || 0) - (a._timestamp || 0);
        });
    } else {
        const sortVal = catalogSort ? catalogSort.value : 'newest';
        if (sortVal === 'newest') {
            filteredSeries.sort((a, b) => b._timestamp - a._timestamp);
        } else if (sortVal === 'oldest') {
            filteredSeries.sort((a, b) => a._timestamp - b._timestamp);
        } else if (sortVal === 'az') {
            filteredSeries.sort((a, b) => a.name.localeCompare(b.name));
        } else if (sortVal === 'za') {
            filteredSeries.sort((a, b) => b.name.localeCompare(a.name));
        }
    }

    renderCatalogGridAnime();
}

// Helper to escape regex special characters
function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Render cards grid
function renderCatalogGrid() {
    if (currentView === 'anime') {
        renderCatalogGridAnime();
    } else {
        renderCatalogGridEpisodes();
    }
}

function renderCatalogGridEpisodes() {
    catalogGrid.innerHTML = '';
    
    if (catalogLayout === 'list') {
        catalogGrid.classList.add('list-view');
    } else {
        catalogGrid.classList.remove('list-view');
    }
    
    const paginationContainer = document.getElementById('pagination-container');
    
    if (filteredVideos.length === 0) {
        const rawQ = searchInput ? searchInput.value.trim() : '';
        const spellHint = rawQ ? getSpellingSuggestion(rawQ) : null;
        let actionsHtml = '';
        if (lastCrossCatalogMatchCount > 0) {
            actionsHtml += `<button type="button" class="btn btn-primary btn-sm" id="search-switch-all-btn">Search Across Donghua &amp; Anime (${lastCrossCatalogMatchCount} found)</button>`;
        }
        if (spellHint) {
            actionsHtml += `<button type="button" class="btn btn-outline btn-sm" id="search-spell-btn" data-suggest="${escapeHtmlSafe(spellHint)}">Did you mean: ${escapeHtmlSafe(spellHint)}?</button>`;
        }
        if (rawQ || activeFilter !== 'All' || activeScheduleDay) {
            actionsHtml += `<button type="button" class="btn btn-outline btn-sm" id="search-reset-all-btn">Reset Search &amp; Filters</button>`;
        }
        catalogGrid.innerHTML = `
            <div class="loading-state">
                <p>🔍 No videos match your current search/filters${rawQ ? ` for "${escapeHtmlSafe(rawQ)}"` : ''}.</p>
                ${actionsHtml ? `<div class="search-empty-actions">${actionsHtml}</div>` : ''}
            </div>
        `;
        const switchAllBtn = document.getElementById('search-switch-all-btn');
        if (switchAllBtn) {
            switchAllBtn.addEventListener('click', () => {
                activeSourceFilter = 'all';
                updateSourcePillsUI('all');
                activeFilter = 'All';
                activeScheduleDay = null;
                applyFiltersAndSearch();
            });
        }
        const spellBtn = document.getElementById('search-spell-btn');
        if (spellBtn) {
            spellBtn.addEventListener('click', () => {
                searchInput.value = spellBtn.dataset.suggest || '';
                saveRecentSearch(searchInput.value);
                applyFiltersAndSearch();
            });
        }
        const resetBtn = document.getElementById('search-reset-all-btn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                searchInput.value = '';
                activeFilter = 'All';
                activeScheduleDay = null;
                document.querySelectorAll('.schedule-btn').forEach(b => b.classList.remove('active'));
                generateFilterTags();
                applyFiltersAndSearch();
            });
        }
        if (paginationContainer) paginationContainer.style.display = 'none';
        return;
    }
    
    const visibleVideos = filteredVideos.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
    
    visibleVideos.forEach((video) => {
        const mainIndex = video._isAnime ? `anime-${video.seriesSlug}-${video.epNum || 0}` : allVideos.indexOf(video);
        
        const card = document.createElement('div');
        card.className = video._isAnime ? 'video-card anime-card' : 'video-card';
        card.id = `video-card-${mainIndex}`;
        
        const formattedDate = formatDate(video.pubDate);
        const epText = video._isAnime && video.epNum ? `Ep ${video.epNum}` : extractEpisodeText(video.title);
        const titleClean = sanitizeTitle(video.title);
        const topBadge = video._isAnime
            ? '<span class="card-badge-top-left card-badge-anime">ANIME</span>'
            : '<span class="card-badge-top-left">ONA</span>';
        const isDub = /\bdub\b/i.test(video.title || '');
        const subBadge = video._isAnime
            ? (video.mirrorCount > 1 ? `${isDub ? 'Sub & Dub' : 'Sub'} (${video.mirrorCount})` : (isDub ? 'Sub & Dub' : 'Sub'))
            : 'Sub';
        
        const isWatched = userWatched.includes(video.link);
        const watchedBadge = isWatched ? `<span class="card-badge-watched">${String.fromCharCode(0x2713)} Watched</span>` : '';
        const progressOverlayHtml = (activeNavFilter === 'History') ? getCardProgressOverlayHtml(video) : '';
        
        card.innerHTML = `
            <div class="card-thumb-wrapper">
                <img src="${video.thumbnail || 'logo.png'}" data-series-slug="${video.seriesSlug || ''}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${titleClean}" loading="lazy">
                ${watchedBadge}
                ${topBadge}
                ${progressOverlayHtml}
                <span class="card-badge-bottom-left">${epText}</span>
                <span class="card-badge-bottom-right">${subBadge}</span>
            </div>
            <div class="card-details">
                <h3 class="card-title">${titleClean}</h3>
                <div class="card-meta">
                    <span class="card-time-badge">${String.fromCodePoint(0x1F4C5)} ${formattedDate}</span>
                </div>
            </div>
        `;
        
        card.addEventListener('click', () => {
            window.location.hash = getVideoHashUrl(video);
        });
        
        catalogGrid.appendChild(card);
    });

    // Render Pagination
    const totalPages = Math.ceil(filteredVideos.length / itemsPerPage);
    if (totalPages > 1) {
        if (paginationContainer) {
            paginationContainer.style.display = 'flex';
            renderPaginationControls(totalPages);
        }
    } else {
        if (paginationContainer) paginationContainer.style.display = 'none';
    }
}

function renderCatalogGridAnime() {
    catalogGrid.innerHTML = '';
    
    if (catalogLayout === 'list') {
        catalogGrid.classList.add('list-view');
    } else {
        catalogGrid.classList.remove('list-view');
    }
    
    const paginationContainer = document.getElementById('pagination-container');
    
    if (filteredSeries.length === 0) {
        const rawQ = searchInput ? searchInput.value.trim() : '';
        const spellHint = rawQ ? getSpellingSuggestion(rawQ) : null;
        let actionsHtml = '';
        if (lastCrossCatalogMatchCount > 0) {
            actionsHtml += `<button type="button" class="btn btn-primary btn-sm" id="anime-search-switch-all-btn">Search Across Donghua &amp; Anime (${lastCrossCatalogMatchCount} series)</button>`;
        }
        if (spellHint) {
            actionsHtml += `<button type="button" class="btn btn-outline btn-sm" id="anime-search-spell-btn" data-suggest="${escapeHtmlSafe(spellHint)}">Did you mean: ${escapeHtmlSafe(spellHint)}?</button>`;
        }
        if (rawQ || activeFilter !== 'All') {
            actionsHtml += `<button type="button" class="btn btn-outline btn-sm" id="anime-search-reset-btn">Reset Search &amp; Filters</button>`;
        }
        catalogGrid.innerHTML = `
            <div class="loading-state">
                <p>🎬 No anime series match your current search/filters${rawQ ? ` for "${escapeHtmlSafe(rawQ)}"` : ''}.</p>
                ${actionsHtml ? `<div class="search-empty-actions">${actionsHtml}</div>` : ''}
            </div>
        `;
        const switchAllBtn = document.getElementById('anime-search-switch-all-btn');
        if (switchAllBtn) {
            switchAllBtn.addEventListener('click', () => {
                activeSourceFilter = 'all';
                updateSourcePillsUI('all');
                currentView = 'episodes';
                activeFilter = 'All';
                applyFiltersAndSearch();
            });
        }
        const spellBtn = document.getElementById('anime-search-spell-btn');
        if (spellBtn) {
            spellBtn.addEventListener('click', () => {
                searchInput.value = spellBtn.dataset.suggest || '';
                saveRecentSearch(searchInput.value);
                applyFiltersAndSearch();
            });
        }
        const resetBtn = document.getElementById('anime-search-reset-btn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                searchInput.value = '';
                activeFilter = 'All';
                generateFilterTags();
                applyFiltersAndSearch();
            });
        }
        if (paginationContainer) paginationContainer.style.display = 'none';
        return;
    }
    
    const visibleSeries = filteredSeries.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
    
    visibleSeries.forEach((series) => {
        // Find the maximum episode number in this series
        let maxEpNum = 0;
        series.episodes.forEach(e => {
            const num = e._isAnime ? (e.epNum || 0) : getEpisodeNumber(e.title);
            if (num > maxEpNum) maxEpNum = num;
        });
        const epCount = series.episodes ? series.episodes.length : 0;
        const epText = epCount > 1 ? `${epCount} Episodes` : (maxEpNum > 0 ? `Ep ${maxEpNum}` : 'Latest');
        const seriesBadge = series._isAnime
            ? '<span class="card-badge-top-left card-badge-anime">ANIME SERIES</span>'
            : '<span class="card-badge-top-left">Series</span>';
        
        const formattedDate = formatDate(series.pubDate);
        const titleClean = series.name;
        
        const card = document.createElement('div');
        card.className = series._isAnime ? 'video-card anime-series-card anime-card' : 'video-card anime-series-card';
        
        card.innerHTML = `
            <div class="card-thumb-wrapper">
                <img src="${series.thumbnail || 'logo.png'}" data-series-slug="${series.seriesSlug || ''}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${titleClean}" loading="lazy">
                ${seriesBadge}
                <span class="card-badge-bottom-left">${epText}</span>
                <span class="card-badge-bottom-right">Sub &amp; HD</span>
            </div>
            <div class="card-details">
                <h3 class="card-title">${titleClean}</h3>
                <div class="card-meta">
                    <span class="card-time-badge">📅 Updated: ${formattedDate}</span>
                </div>
            </div>
        `;
        
        card.addEventListener('click', () => {
            if (series._isAnime && series.seriesSlug) {
                const sorted = [...series.episodes].sort((a, b) => (a.epNum || 0) - (b.epNum || 0));
                const startEp = sorted[0] ? (sorted[0].epNum || 0) : 0;
                window.location.hash = `#watch?anime=${encodeURIComponent(series.seriesSlug)}&ep=${startEp}`;
                return;
            }
            searchInput.value = series.name;
            currentView = 'episodes';
            if (sortContainer) sortContainer.style.display = 'none';
            catalogHeading.textContent = 'Latest Release';
            syncActiveNavState('All');
            activeNavFilter = 'All';
            applyFiltersAndSearch();
            scrollToCatalog();
        });
        
        catalogGrid.appendChild(card);
    });
    
    // Render Pagination
    const totalPages = Math.ceil(filteredSeries.length / itemsPerPage);
    if (totalPages > 1) {
        if (paginationContainer) {
            paginationContainer.style.display = 'flex';
            renderPaginationControls(totalPages);
        }
    } else {
        if (paginationContainer) paginationContainer.style.display = 'none';
    }
}

let _lastTrackedGaKey = '';
let _gaSearchDebounceTimer = null;

function trackWatchAnalytics({ title, pathKey, canonicalUrl, seriesSlug = '', epNum = 0, contentType = 'donghua' }) {
    if (!pathKey || _lastTrackedGaKey === pathKey) return;
    _lastTrackedGaKey = pathKey;
    try {
        if (typeof gtag === 'function') {
            gtag('event', 'page_view', {
                page_title: title,
                page_location: canonicalUrl,
                page_path: pathKey
            });
            gtag('event', 'watch_episode', {
                content_type: contentType,
                series_slug: String(seriesSlug || ''),
                episode_number: Number(epNum || 0),
                episode_title: title
            });
        }
        if (typeof firebase !== 'undefined' && typeof firebase.analytics === 'function') {
            firebase.analytics().logEvent('watch_episode', {
                content_type: contentType,
                series_slug: String(seriesSlug || ''),
                episode_number: Number(epNum || 0),
                episode_title: title
            });
        }
    } catch (e) {}
}

function wireWatchShareControls(title, shareUrl) {
    const cleanShareUrl = shareUrl || window.location.href;
    const shareTitle = `${title} - FallenAnime`;
    const shareBtn = document.getElementById('watch-share-btn');
    if (shareBtn) {
        shareBtn.onclick = () => {
            const vid = document.getElementById('fa-html5-player');
            const curSec = vid && Number.isFinite(vid.currentTime) && vid.currentTime >= 10 ? Math.floor(vid.currentTime) : 0;
            const urlObj = new URL(cleanShareUrl, window.location.origin);
            if (curSec >= 10) urlObj.searchParams.set('t', String(curSec));
            const finalUrl = urlObj.toString();
            if (navigator.share) {
                navigator.share({ title: shareTitle, text: `Watch ${title} free on FallenAnime!`, url: finalUrl }).catch(() => {});
                return;
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(finalUrl).then(() => {
                    shareBtn.innerHTML = '<span>✅</span> Copied!';
                    setTimeout(() => { shareBtn.innerHTML = '<span>🔗</span> Share'; }, 2000);
                }).catch(() => {});
            }
        };
    }

    const shareBox = document.getElementById('share-box');
    const shareLinksGrid = document.getElementById('share-links-grid');
    if (!shareBox || !shareLinksGrid) return;
    shareLinksGrid.innerHTML = '';
    shareBox.style.display = 'block';

    const encodedUrl = encodeURIComponent(cleanShareUrl);
    const encodedText = encodeURIComponent(`Watch ${title} free on FallenAnime!`);
    const platforms = [
        { name: 'WhatsApp', icon: '💬', url: `https://api.whatsapp.com/send?text=${encodedText}%20${encodedUrl}`, color: '#25D366' },
        { name: 'Telegram', icon: '✈️', url: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`, color: '#0088cc' },
        { name: 'Twitter / X', icon: '🐦', url: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`, color: '#1DA1F2' },
        { name: 'Facebook', icon: '👥', url: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`, color: '#1877F2' }
    ];
    platforms.forEach(p => {
        const link = document.createElement('a');
        link.className = 'btn';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.href = p.url;
        link.style.cssText = 'font-size:0.85rem;padding:0.5rem 1rem;border-radius:50px;background-color:var(--bg-tertiary);border:1px solid var(--border-color);color:var(--text-primary);display:inline-flex;align-items:center;gap:6px;transition:var(--transition);text-decoration:none;';
        link.innerHTML = `<span>${p.icon}</span> <span>${p.name}</span>`;
        link.onmouseenter = () => { link.style.borderColor = p.color; link.style.boxShadow = `0 0 10px ${p.color}80`; link.style.transform = 'translateY(-2px)'; };
        link.onmouseleave = () => { link.style.borderColor = 'var(--border-color)'; link.style.boxShadow = 'none'; link.style.transform = 'translateY(0)'; };
        shareLinksGrid.appendChild(link);
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn';
    copyBtn.style.cssText = 'font-size:0.85rem;padding:0.5rem 1rem;border-radius:50px;background-color:var(--bg-tertiary);border:1px solid var(--border-color);color:var(--text-primary);display:inline-flex;align-items:center;gap:6px;cursor:pointer;transition:var(--transition);';
    copyBtn.innerHTML = `<span>🔗</span> <span>Copy Link</span>`;
    copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(cleanShareUrl).then(() => {
            copyBtn.innerHTML = `<span>✅</span> <span>Copied!</span>`;
            copyBtn.style.borderColor = 'var(--success)';
            setTimeout(() => { copyBtn.innerHTML = `<span>🔗</span> <span>Copy Link</span>`; copyBtn.style.borderColor = 'var(--border-color)'; }, 2000);
        }).catch(() => {});
    });
    copyBtn.onmouseenter = () => { copyBtn.style.borderColor = 'var(--accent-red)'; copyBtn.style.boxShadow = '0 0 10px var(--accent-red-glow)'; copyBtn.style.transform = 'translateY(-2px)'; };
    copyBtn.onmouseleave = () => { copyBtn.style.borderColor = 'var(--border-color)'; copyBtn.style.boxShadow = 'none'; copyBtn.style.transform = 'translateY(0)'; };
    shareLinksGrid.appendChild(copyBtn);
}

// Handle Hash & Query Routing
function handleHashRoute() {
    const hash = window.location.hash;
    if (hash.startsWith('#watch?anime=')) {
        const params = new URLSearchParams(hash.slice('#watch?'.length));
        const seriesSlug = params.get('anime');
        const epNum = parseFloat(params.get('ep') || '0');
        if (seriesSlug) {
            showAnimeWatchView(seriesSlug, epNum, true);
            return;
        }
    }
    if (hash.startsWith('#watch?idx=')) {
        const index = parseInt(hash.split('idx=')[1]);
        if (!isNaN(index) && allVideos[index]) {
            currentAnimeSeriesEpisodes = null;
            showWatchView(index, true);
            return;
        }
    }
    if (!hash || hash === '#') {
        try {
            const qParams = new URLSearchParams(window.location.search);
            const qAnime = (qParams.get('anime') || '').trim();
            if (qAnime) {
                const qEp = parseFloat(qParams.get('ep') || '0');
                showAnimeWatchView(qAnime, qEp, true);
                return;
            }
            if (qParams.has('idx')) {
                const qIdx = parseInt(qParams.get('idx'), 10);
                if (!isNaN(qIdx) && allVideos[qIdx]) {
                    currentAnimeSeriesEpisodes = null;
                    window.location.hash = `#watch?idx=${qIdx}`;
                    return;
                }
            }
        } catch (e) {}
    }
    
    // Default: Catalog View (Player hidden)
    hideWatchView();
}

// Show watch view and render player
function showWatchView(index, scroll = true) {
    const video = allVideos[index];
    if (!video) return;

    if (scroll && window._failedMirrors) {
        window._failedMirrors.clear();
    }

    // Show watch section, collapse catalog view spacing
    watchSection.style.display = 'block';
    catalogHeading.textContent = 'Browse More Episodes';

    // Find detailed video with mirrors and description from dynamic loading
    let detailedVideo = null;
    if (video.mirrors) {
        video.mirrors = reorderMirrors(video.mirrors);
        detailedVideo = video;
        currentDetailedVideo = video;
    }

    if (!video.mirrors && !video._isLoadingMirrors) {
        video._isLoadingMirrors = true;
        const slug = video.link.replace('https://animexin.dev/', '').replace('https://luciferdonghua.in/', '').replace(/\/$/, '');
        fetch(`episodes/${slug}.json`)
            .then(res => {
                if (!res.ok) throw new Error("Failed to load episode details");
                return res.json();
            })
            .then(data => {
                video.mirrors = reorderMirrors(data.mirrors || []);
                video.downloads = data.downloads || [];
                video.description = data.description || "";
                video._isLoadingMirrors = false;
                
                // If user is still on this watch page, refresh watch view
                const currentHash = window.location.hash;
                const qIdxParam = (!currentHash && window.location.search) ? parseInt(new URLSearchParams(window.location.search).get('idx') || '', 10) : NaN;
                if (currentHash.startsWith('#watch?idx=')) {
                    const currentIdx = parseInt(currentHash.split('idx=')[1]);
                    if (currentIdx === index) {
                        showWatchView(index, false); // Re-render watch view without resetting scroll
                    }
                } else if (qIdxParam === index) {
                    showWatchView(index, false);
                }
            })
            .catch(err => {
                console.error("Error loading episode details:", err);
                video._isLoadingMirrors = false;
                if (mirrorSelect) mirrorSelect.innerHTML = '<option>Failed to load players</option>';
                if (playerContainer) {
                    playerContainer.innerHTML = `
                        <div class="player-placeholder" style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 360px;">
                            <p style="color: var(--danger); font-size: 0.95rem; font-weight: 600;">❌ Failed to load players and mirrors for this episode.</p>
                            <p style="font-size: 0.85rem; color: var(--text-secondary); margin-top: 5px;">Please try reloading the page or select another episode.</p>
                        </div>
                    `;
                }
            });
    }

    // Update Document Title and Meta details for SEO
    const episodeTitle = sanitizeTitle(video.title);
    const episodeDesc = detailedVideo && detailedVideo.description 
        ? detailedVideo.description.substring(0, 160).trim() + '...' 
        : `Watch ${episodeTitle} in high quality with English and Indonesian subtitles.`;
    const cleanedDesc = episodeDesc.replace(/AnimeXin/gi, 'FallenAnime');
    const baseOrigin = window.location.hostname.endsWith('fallenanime.xyz') ? 'https://fallenanime.xyz' : window.location.origin;
    const episodeUrl = `${baseOrigin}/?idx=${index}`;
    const rawThumb = video.thumbnail || 'banner.png';
    const episodeThumb = /^https?:\/\//i.test(rawThumb) ? rawThumb : `${baseOrigin}/${rawThumb.replace(/^\//, '')}`;
    trackWatchAnalytics({ title: `${episodeTitle} - FallenAnime`, pathKey: `/?idx=${index}`, canonicalUrl: episodeUrl, seriesSlug: getSeriesName(video.title), epNum: parseFloat((extractEpisodeText(video.title) || '').replace(/[^\d.]/g, '')) || 0, contentType: 'donghua' });

    document.title = `${episodeTitle} - FallenAnime`;
    
    const metaDesc = document.getElementById('meta-description');
    if (metaDesc) metaDesc.setAttribute('content', cleanedDesc);
    
    const canonicalLink = document.getElementById('link-canonical');
    if (canonicalLink) canonicalLink.setAttribute('href', episodeUrl);
    
    // Update OpenGraph details
    const ogTitle = document.getElementById('meta-og-title');
    if (ogTitle) ogTitle.setAttribute('content', `${episodeTitle} - FallenAnime`);
    
    const ogDesc = document.getElementById('meta-og-description');
    if (ogDesc) ogDesc.setAttribute('content', cleanedDesc);
    
    const ogImage = document.getElementById('meta-og-image');
    if (ogImage) ogImage.setAttribute('content', episodeThumb);
    
    const ogUrl = document.getElementById('meta-og-url');
    if (ogUrl) ogUrl.setAttribute('content', episodeUrl);
    
    // Update Twitter details
    const twTitle = document.getElementById('meta-tw-title');
    if (twTitle) twTitle.setAttribute('content', `${episodeTitle} - FallenAnime`);
    
    const twDesc = document.getElementById('meta-tw-description');
    if (twDesc) twDesc.setAttribute('content', cleanedDesc);
    
    const twImage = document.getElementById('meta-tw-image');
    if (twImage) twImage.setAttribute('content', episodeThumb);

    // Inject dynamic JSON-LD VideoObject schema for Google Video Search indexing
    let schemaScript = document.getElementById('schema-video-object');
    if (!schemaScript) {
        schemaScript = document.createElement('script');
        schemaScript.type = 'application/ld+json';
        schemaScript.id = 'schema-video-object';
        document.head.appendChild(schemaScript);
    }
    
    const defaultEmbedUrl = detailedVideo && detailedVideo.mirrors && detailedVideo.mirrors.length > 0 
        ? (detailedVideo.mirrors[0].embedUrl || "") 
        : "";
    
    const videoSchema = {
        "@context": "https://schema.org",
        "@type": "VideoObject",
        "name": episodeTitle,
        "description": detailedVideo && detailedVideo.description 
            ? detailedVideo.description.replace(/AnimeXin/gi, 'FallenAnime') 
            : `Watch ${episodeTitle} on FallenAnime with English and Indonesian subtitles.`,
        "thumbnailUrl": [
            episodeThumb
        ],
        "uploadDate": video.pubDate ? new Date(video.pubDate).toISOString() : new Date().toISOString(),
        "embedUrl": defaultEmbedUrl
    };
    
    schemaScript.textContent = JSON.stringify(videoSchema, null, 2);
    
    // Hide home sections
    const cwSec = document.getElementById('continue-watching-section');
    if (cwSec) cwSec.style.display = 'none';
    scheduleSection.style.display = 'none';
    popularSection.style.display = 'none';
    if (popularAnimeSection) popularAnimeSection.style.display = 'none';
    if (heroSpotlight) heroSpotlight.style.display = 'none';
    
    // Scroll to player smooth if requested
    if (scroll) {
        watchSection.scrollIntoView({ behavior: 'smooth' });
    }

    // Populate Details
    watchTitle.textContent = sanitizeTitle(video.title);
    watchDate.textContent = `Published: ${formatDate(video.pubDate)}`;
    watchDescription.textContent = detailedVideo 
        ? (detailedVideo.description || 'No synopsis details available.').replace(/AnimeXin/gi, 'FallenAnime')
        : 'Loading synopsis details...';
    
    // Highlight currently playing card in grid if visible
    document.querySelectorAll('.video-card').forEach(c => c.classList.remove('playing'));
    const activeCard = document.getElementById(`video-card-${index}`);
    if (activeCard) activeCard.classList.add('playing');

    // Populate Categories
    watchCategories.innerHTML = '';
    if (video.categories && Array.isArray(video.categories)) {
        video.categories.forEach(c => {
            if (c && typeof c === 'string' && c.trim().length > 0) {
                const tag = document.createElement('span');
                tag.className = 'category-tag';
                tag.textContent = c.trim();
                watchCategories.appendChild(tag);
            }
        });
    }

    // Populate Mirrors dropdown & Player
    mirrorSelect.innerHTML = '';
    
    if (!detailedVideo) {
        // Show Loading State
        mirrorSelect.innerHTML = '<option>Loading video mirrors...</option>';
        const downloadBox = document.getElementById('download-box');
        if (downloadBox) downloadBox.style.display = 'none';
        const shareBox = document.getElementById('share-box');
        if (shareBox) shareBox.style.display = 'none';
        
        playerContainer.innerHTML = `
            <div class="player-placeholder" style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 360px;">
                <div style="width: 40px; height: 40px; border: 4px solid rgba(229, 9, 20, 0.1); border-top-color: var(--accent-red); border-radius: 50%; animation: spin 1s linear infinite; margin-bottom: 1.25rem;"></div>
                <p style="color: var(--text-secondary); font-size: 0.95rem; font-weight: 600;">Loading video players and mirrors... Please wait a moment.</p>
            </div>
        `;
    } else if (detailedVideo.mirrors && detailedVideo.mirrors.length > 0) {
        // Mirrors are already prioritized by English Sub and reliable CDN via reorderMirrors
        detailedVideo.mirrors.forEach((mirror) => {
            const opt = document.createElement('option');
            opt.value = mirror.index;
            opt.textContent = mirror.label;
            mirrorSelect.appendChild(opt);
        });
        
        // Listen to mirror changes
        mirrorSelect.onchange = () => {
            const selectedIdx = mirrorSelect.value;
            const mirror = detailedVideo.mirrors.find(m => m.index == selectedIdx);
            if (mirror) {
                loadMirrorPlayer(mirror, detailedVideo.title);
            }
        };

        // Wire up manual Next Working Mirror button
        const switchBtn = document.getElementById('btn-switch-next-mirror');
        if (switchBtn) {
            switchBtn.onclick = (e) => {
                e.preventDefault();
                switchToNextWorkingMirror("User clicked switch button");
            };
        }

        // Load highest-priority mirror (English Sub #1) as default
        loadMirrorPlayer(detailedVideo.mirrors[0], detailedVideo.title);

        // Populate download/source links
        const downloadBox = document.getElementById('download-box');
        const downloadLinksGrid = document.getElementById('download-links-grid');
        if (downloadBox && downloadLinksGrid) {
            downloadLinksGrid.innerHTML = '';
            downloadBox.style.display = 'block';
            
            // Render high-quality direct downloads if present
            if (detailedVideo.downloads && detailedVideo.downloads.length > 0) {
                detailedVideo.downloads.forEach((dl) => {
                    const url = dl.url || "";
                    if (url) {
                        const link = document.createElement('a');
                        link.className = 'btn';
                        link.target = '_blank';
                        link.href = url;
                        link.style.fontSize = '0.85rem';
                        link.style.padding = '0.5rem 1rem';
                        link.style.borderRadius = '50px';
                        link.style.backgroundColor = 'var(--bg-tertiary)';
                        link.style.border = '1px solid var(--border-color)';
                        link.style.color = 'var(--text-primary)';
                        link.style.display = 'inline-flex';
                        link.style.alignItems = 'center';
                        link.style.gap = '6px';
                        link.style.transition = 'var(--transition)';
                        
                        let label = dl.label || "Download";
                        let icon = "📥";
                        if (label.toLowerCase().includes('mediafire')) {
                            icon = "🔥";
                        } else if (label.toLowerCase().includes('terabox')) {
                            icon = "📦";
                        } else if (label.toLowerCase().includes('mirror')) {
                            icon = "🔗";
                        }
                        
                        const langLabel = dl.language ? ` [${dl.language.replace('Subtitle ', '')}]` : '';
                        link.innerHTML = `<span>${icon}</span> <span>${label}${langLabel}</span>`;
                        
                        // Hover animation
                        link.onmouseenter = () => {
                            link.style.borderColor = 'var(--accent-red)';
                            link.style.boxShadow = '0 0 10px var(--accent-red-glow)';
                            link.style.transform = 'translateY(-2px)';
                        };
                        link.onmouseleave = () => {
                            link.style.borderColor = 'var(--border-color)';
                            link.style.boxShadow = 'none';
                            link.style.transform = 'translateY(0)';
                        };
                        
                        downloadLinksGrid.appendChild(link);
                    }
                });
            } else {
                // Fallback to mirrors for download
                detailedVideo.mirrors.forEach((mirror) => {
                    const url = mirror.embedUrl || "";
                    if (url) {
                        const link = document.createElement('a');
                        link.className = 'btn';
                        link.target = '_blank';
                        link.href = url;
                        link.style.fontSize = '0.85rem';
                        link.style.padding = '0.5rem 1rem';
                        link.style.borderRadius = '50px';
                        link.style.backgroundColor = 'var(--bg-tertiary)';
                        link.style.border = '1px solid var(--border-color)';
                        link.style.color = 'var(--text-primary)';
                        link.style.display = 'inline-flex';
                        link.style.alignItems = 'center';
                        link.style.gap = '6px';
                        link.style.transition = 'var(--transition)';
                        
                        let label = mirror.label || "Mirror";
                        let icon = "🔗";
                        if (label.toLowerCase().includes('mega')) {
                            icon = "🔴";
                        } else if (label.toLowerCase().includes('odysee')) {
                            icon = "🚀";
                        } else if (label.toLowerCase().includes('dailymotion')) {
                            icon = "📺";
                        } else if (label.toLowerCase().includes('ok.ru')) {
                            icon = "🆗";
                        } else if (label.toLowerCase().includes('rumble')) {
                            icon = "🟢";
                        } else if (label.toLowerCase().includes('streamwish')) {
                            icon = "✨";
                        } else if (label.toLowerCase().includes('dood')) {
                            icon = "🐶";
                        }
                        
                        link.innerHTML = `<span>${icon}</span> <span>Download (${label})</span>`;
                        
                        // Hover animation
                        link.onmouseenter = () => {
                            link.style.borderColor = 'var(--accent-red)';
                            link.style.boxShadow = '0 0 10px var(--accent-red-glow)';
                            link.style.transform = 'translateY(-2px)';
                        };
                        link.onmouseleave = () => {
                            link.style.borderColor = 'var(--border-color)';
                            link.style.boxShadow = 'none';
                            link.style.transform = 'translateY(0)';
                        };
                        
                        downloadLinksGrid.appendChild(link);
                    }
                });
            }
        }

        // Populate share links with clean query URL
        const shareBase = window.location.hostname.endsWith('fallenanime.xyz') ? 'https://fallenanime.xyz' : window.location.origin;
        wireWatchShareControls(detailedVideo.title, `${shareBase}/?idx=${index}`);
    } else {
        const downloadBox = document.getElementById('download-box');
        if (downloadBox) downloadBox.style.display = 'none';
        const shareBox = document.getElementById('share-box');
        if (shareBox) shareBox.style.display = 'none';
        playerContainer.innerHTML = `
            <div class="player-placeholder">
                <p style="color: var(--danger)">❌ No video stream mirrors found for this episode.</p>
            </div>
        `;
    }

    // Populate Sidebar playlist (Up Next)
    renderSidebarList(index);

    // Setup Episode Navigation (Prev / Next)
    const epPrevBtn = document.getElementById('ep-prev-btn');
    const epListBtn = document.getElementById('ep-list-btn');
    const epNextBtn = document.getElementById('ep-next-btn');

    if (epPrevBtn && epListBtn && epNextBtn) {
        // Clone buttons to clear existing listeners
        const newPrev = epPrevBtn.cloneNode(true);
        const newNext = epNextBtn.cloneNode(true);
        const newList = epListBtn.cloneNode(true);
        
        epPrevBtn.parentNode.replaceChild(newPrev, epPrevBtn);
        epNextBtn.parentNode.replaceChild(newNext, epNextBtn);
        epListBtn.parentNode.replaceChild(newList, epListBtn);

        // Find related videos from same series
        const seriesName = getSeriesName(video.title);
        let relatedVideos = [];
        if (seriesName) {
            relatedVideos = allVideos.filter(v => {
                return v.title.toLowerCase().includes(seriesName.toLowerCase());
            });
        }
        
        // Sort related videos by episode number ascending (1, 2, 3, 4 etc.)
        relatedVideos.sort((a, b) => {
            const epA = getEpisodeNumber(a.title);
            const epB = getEpisodeNumber(b.title);
            if (epA > 0 && epB > 0 && epA !== epB) {
                return epA - epB;
            }
            return (new Date(a.pubDate || 0)) - (new Date(b.pubDate || 0));
        });

        // Find current video index in series list
        const currentIdxInRelated = relatedVideos.findIndex(v => v.link === video.link);

        if (currentIdxInRelated !== -1) {
            // Next Episode (higher number in ascending list: 1 -> 2 -> 3)
            const nextVideoObj = relatedVideos[currentIdxInRelated + 1];
            if (nextVideoObj) {
                newNext.disabled = false;
                newNext.onclick = () => {
                    const mainIndex = allVideos.findIndex(v => v.link === nextVideoObj.link);
                    if (mainIndex !== -1) window.location.hash = `#watch?idx=${mainIndex}`;
                };
            } else {
                newNext.disabled = true;
            }

            // Previous Episode (lower number in ascending list: 3 -> 2 -> 1)
            const prevVideoObj = relatedVideos[currentIdxInRelated - 1];
            if (prevVideoObj) {
                newPrev.disabled = false;
                newPrev.onclick = () => {
                    const mainIndex = allVideos.findIndex(v => v.link === prevVideoObj.link);
                    if (mainIndex !== -1) window.location.hash = `#watch?idx=${mainIndex}`;
                };
            } else {
                newPrev.disabled = true;
            }
        } else {
            newPrev.disabled = true;
            newNext.disabled = true;
        }

        // List button scroll to sidebar
        newList.onclick = () => {
            const sidebarSection = document.querySelector('.watch-sidebar');
            if (sidebarSection) {
                sidebarSection.scrollIntoView({ behavior: 'smooth' });
            }
        };
    }

    // Track watch history and update Favorites Button state
    if (video.link) {
        markEpisodeWatched(video.link);
        updateFavoriteButtonState(video.link);
        loadCommentsForEpisode(video.link);
    }
}

// Hide watch section
function hideWatchView() {
    stopPlaybackTracking();
    watchSection.style.display = 'none';
    if (catalogHeading && catalogHeading.textContent === 'Browse More Episodes') catalogHeading.textContent = 'Latest Release';
    playerContainer.innerHTML = `
        <div class="player-placeholder">
            <p>Select an episode or mirror to begin playback.</p>
        </div>
    `;
    
    // Clean query watch params if user navigated home from a shared ?anime= / ?idx= URL
    try {
        if (/[?&](?:anime|idx|ep|t)=/i.test(window.location.search)) {
            const u = new URL(window.location.href);
            ['anime', 'idx', 'ep', 't'].forEach(k => u.searchParams.delete(k));
            window.history.replaceState(null, '', u.pathname + (u.searchParams.toString() ? '?' + u.searchParams.toString() : '') + window.location.hash);
        }
    } catch (e) {}

    // Show home sections
    renderContinueWatchingSection();
    scheduleSection.style.display = 'block';
    popularSection.style.display = 'block';
    if (popularAnimeSection && allAnimeVideos.length > 0) popularAnimeSection.style.display = 'block';
    if (heroSpotlight && heroSpotlight.dataset.ready === '1') heroSpotlight.style.display = 'block';

    // Reset SEO Metadata to default
    document.title = 'FallenAnime';
    
    const metaDesc = document.getElementById('meta-description');
    if (metaDesc) metaDesc.setAttribute('content', 'Watch high-quality Donghua and Anime with English and Indonesian subtitles. Automatically synced from FallenAnime.');
    
    const homeUrl = 'https://fallenanime.xyz/';
    const homeBanner = 'https://fallenanime.xyz/banner.png';
    const canonicalLink = document.getElementById('link-canonical');
    if (canonicalLink) canonicalLink.setAttribute('href', homeUrl);
    
    const ogTitle = document.getElementById('meta-og-title');
    if (ogTitle) ogTitle.setAttribute('content', 'FallenAnime - Watch Free Donghua & Anime Sub');
    
    const ogDesc = document.getElementById('meta-og-description');
    if (ogDesc) ogDesc.setAttribute('content', 'Watch high-quality Donghua and Anime with English and Indonesian subtitles. Automatically synced from FallenAnime.');
    
    const ogImage = document.getElementById('meta-og-image');
    if (ogImage) ogImage.setAttribute('content', homeBanner);
    
    const ogUrl = document.getElementById('meta-og-url');
    if (ogUrl) ogUrl.setAttribute('content', homeUrl);
    
    const twTitle = document.getElementById('meta-tw-title');
    if (twTitle) twTitle.setAttribute('content', 'FallenAnime - Watch Free Donghua & Anime Sub');
    
    const twDesc = document.getElementById('meta-tw-description');
    if (twDesc) twDesc.setAttribute('content', 'Watch high-quality Donghua and Anime with English and Indonesian subtitles. Automatically synced from FallenAnime.');
    
    const twImage = document.getElementById('meta-tw-image');
    if (twImage) twImage.setAttribute('content', homeBanner);
    
    // Remove dynamic VideoObject schema
    const schemaScript = document.getElementById('schema-video-object');
    if (schemaScript) {
        schemaScript.remove();
    }
}

// Check if mirror is a placeholder / not released yet
function isDeadMirrorHost(text) {
    if (!text) return false;
    const lower = text.toLowerCase();
    return /fembed|sbbrisk|streamsb|sbfull|sblongvu|sblanh|sblona|sbrapid|sbrity|sbsonic|sbspeed|sbthe|sbhight|sbchill|sbface|sbanh|embedsb|likessb|watchsb|viewsb|lvturbo|streamhub|verystream|openload|streamango|vidoza|emturbovid|turbovidhls|bembed\.net|embedv\.net|filemoon\.in|hgcloud\.to|iplayerhls|listeamed\.net|livesportshd|luluvid\.com|mixdroop\.bz|mixdrop\.co|mixdroop\.co|playmate\.to|v6embed|videovard|vid-guard|vidmoly\.(?:me|to|net|biz)|vkspeed|vtbe\.net|vtbe\.to|vtube\.to|wolfstream|gogoanime\.org\.es|megacloud\.bloggy|sfastwish|dooood\.com|doods\.pro|nova\.upn|upn\.one|seekplayer\.vip|misterdonghua\.in|embedwish\.com|swishsrv\.com|swdyu\.com|filelions\.(?:live|online|to)|flaswish\.com|wishfast\.top|dsvplay\.com|d-s\.io|dood\.(?:la|work|cx)|gdplayer\.top|muvix\.us|short\.ink|player\.vimeo\.com|guccihide\.com|drivejwplayer\.xyz|vidstreaming\.io|database\.gdriveplayer\.to|zuperdrive\.my\.id/.test(lower);
}

function isPlaceholderMirror(mirror) {
    if (!mirror) return false;
    const url = (mirror.embedUrl || '').toLowerCase();
    const html = (mirror.embedHtml || '').toLowerCase();
    const label = (mirror.label || '').toLowerCase();
    
    if (url.includes('t.co/') || url.includes('bit.ly/') || url.includes('tinyurl.com/')) return true;
    if (html.includes('t.co/') || html.includes('bit.ly/') || html.includes('tinyurl.com/')) return true;
    if (label.includes('today evening') || label.includes('released soon') || label.includes('placeholder')) return true;
    
    return false;
}

// Global set to track failed mirrors for the current episode session
window._failedMirrors = window._failedMirrors || new Set();

// Shows a non-intrusive floating toast notification when switching mirrors
function showMirrorSwitchToast(message, isError = false) {
    let toast = document.getElementById('mirror-switch-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'mirror-switch-toast';
        toast.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: rgba(20, 20, 20, 0.95);
            border: 1px solid var(--accent-red, #e50914);
            border-left: 5px solid var(--accent-red, #e50914);
            color: #ffffff;
            padding: 12px 20px;
            border-radius: 8px;
            font-size: 0.9rem;
            font-weight: 600;
            display: flex;
            align-items: center;
            gap: 10px;
            z-index: 100000;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.7);
            transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            transform: translateY(-20px);
            opacity: 0;
            pointer-events: none;
            backdrop-filter: blur(8px);
        `;
        document.body.appendChild(toast);
    }
    
    toast.innerHTML = `<span style="font-size: 1.2rem;">${isError ? '⚠️' : '⚡'}</span> <span>${message}</span>`;
    toast.style.transform = 'translateY(0)';
    toast.style.opacity = '1';
    
    if (toast._timer) clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
        toast.style.transform = 'translateY(-20px)';
        toast.style.opacity = '0';
    }, 4000);
}

// Switches to the next available working mirror (prioritizing English Sub)
function switchToNextWorkingMirror(reason = "Server unavailable") {
    if (!currentDetailedVideo || !currentDetailedVideo.mirrors || currentDetailedVideo.mirrors.length <= 1) {
        showMirrorSwitchToast("No alternative mirror servers available for this episode.", true);
        return;
    }
    
    const currentIdx = parseInt(mirrorSelect ? mirrorSelect.value : "1") || 1;
    window._failedMirrors.add(currentIdx);
    
    // Find next untried mirror (mirrors are already sorted by English Sub priority via reorderMirrors)
    let nextMirror = currentDetailedVideo.mirrors.find(m => !window._failedMirrors.has(m.index) && !isPlaceholderMirror(m) && !isDeadMirrorHost(`${m.embedUrl || ""} ${m.embedHtml || ""}`));
    
    // If all untried mirrors are exhausted, reset failed tracking and cycle to next mirror
    if (!nextMirror) {
        window._failedMirrors.clear();
        const curListIdx = currentDetailedVideo.mirrors.findIndex(m => m.index == currentIdx);
        const nextListIdx = (curListIdx + 1) % currentDetailedVideo.mirrors.length;
        nextMirror = currentDetailedVideo.mirrors[nextListIdx];
    }
    
    if (nextMirror) {
        console.log(`[Mirror Auto-Failover] ${reason}. Switching from mirror ${currentIdx} to mirror ${nextMirror.index} (${nextMirror.label})`);
        if (mirrorSelect) mirrorSelect.value = nextMirror.index;
        showMirrorSwitchToast(`Switching to backup server: ${nextMirror.label}`);
        loadMirrorPlayer(nextMirror, currentDetailedVideo.title);
    }
}

const DAILYMOTION_PLAYER_ID = 'xhojl';
const RETIRED_DAILYMOTION_PLAYER_IDS = new Set(['xaahe']);

function extractDailymotionVideoId(url) {
    if (!url || typeof url !== 'string') return null;
    const match = url.match(/(?:(?:dailymotion|daylimotion)\.com\/(?:embed\/video|video)\/|geo\.dailymotion\.com\/player(?:\/[a-zA-Z0-9]+)?\.html\?[^"'\s]*?\bvideo=|dai\.ly\/)([a-zA-Z0-9]+)/i);
    return match ? match[1] : null;
}

function isDailymotionEmbedUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /(?:dailymotion\.com|daylimotion\.com|geo\.dailymotion\.com|dai\.ly)/i.test(url);
}

function normalizeMirrorUrl(url) {
    if (!url || typeof url !== 'string') return url;
    let normalized = url.trim();
    if (normalized.startsWith('//')) {
        normalized = 'https:' + normalized;
    }
    // Rewrite SmartScreen-flagged vidmoly.biz domain to working vidmoly.org
    normalized = normalized.replace(/^(https?:\/\/)(?:www\.)?vidmoly\.biz\b/i, '$1vidmoly.org');
    if (isDailymotionEmbedUrl(normalized)) {
        const videoId = extractDailymotionVideoId(normalized);
        if (videoId) {
            const existingPlayerMatch = normalized.match(/geo\.dailymotion\.com\/player\/([a-zA-Z0-9]+)\.html\?/i);
            const playerId = (existingPlayerMatch && !RETIRED_DAILYMOTION_PLAYER_IDS.has(existingPlayerMatch[1].toLowerCase()))
                ? existingPlayerMatch[1]
                : DAILYMOTION_PLAYER_ID;
            return `https://geo.dailymotion.com/player/${playerId}.html?video=${videoId}`;
        }
    }
    return normalized;
}

function getIframeReferrerPolicy(srcUrl) {
    if (!srcUrl) return '';
    if (isDailymotionEmbedUrl(srcUrl) || /(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(srcUrl)) return 'origin';
    if (/(?:rumble\.com|vidmoly\.|bysesayeveum\.|vidaraa\.|animegg\.org|archive\.org)/i.test(srcUrl)) return 'no-referrer';
    return '';
}

function prepareEmbedHtml(rawHtml) {
    let embedHtml = rawHtml
        .replace(/title="([^"]*)"/g, (match, titleContent) => {
            const sanitizedTitle = titleContent.replace(/AnimeXin(?:\.dev)?/gi, 'FallenAnime');
            return `title="${sanitizedTitle}"`;
        })
        .replace(/itemprop="name"\s+content="([^"]*)"/g, (match, content) => {
            return `itemprop="name" content="${content.replace(/AnimeXin(?:\.dev)?/gi, 'FallenAnime')}"`;
        })
        .replace(/itemprop="description"\s+content="([^"]*)"/g, (match, content) => {
            return `itemprop="description" content="${content.replace(/AnimeXin(?:\.dev)?/gi, 'FallenAnime')}"`;
        });

    embedHtml = embedHtml.replace(/<iframe\b([^>]*)>/gi, (fullMatch, attrs) => {
        let updatedAttrs = attrs.replace(/(\bsrc\s*=\s*)(["'])([^"']+)\2/gi, (m, prefix, quote, srcVal) => {
            return `${prefix}${quote}${normalizeMirrorUrl(srcVal)}${quote}`;
        });

        const srcMatch = updatedAttrs.match(/\bsrc\s*=\s*(["'])([^"']+)\1/i);
        const srcUrl = srcMatch ? srcMatch[2] : '';
        const refPolicy = getIframeReferrerPolicy(srcUrl);

        if (refPolicy) {
            updatedAttrs = updatedAttrs.replace(/\s*\breferrerpolicy\s*=\s*(["'])[^"']*\1/gi, '');
            updatedAttrs += ` referrerpolicy="${refPolicy}"`;
        }

        if (isDailymotionEmbedUrl(srcUrl)) {
            updatedAttrs = updatedAttrs.replace(/\s*\ballow\s*=\s*(["'])[^"']*\1/gi, '');
            updatedAttrs += ` allow="autoplay; fullscreen; picture-in-picture; web-share"`;
        }

        return `<iframe${updatedAttrs}>`;
    });

    return embedHtml;
}

// Load mirror HTML/Iframe into container
function loadMirrorPlayer(mirror, videoTitle) {
    if (!mirror) return;
    
    // Clear any active auto-switch timers and prior playback tracking
    stopPlaybackTracking();
    if (autoSwitchInterval) {
        clearInterval(autoSwitchInterval);
        autoSwitchInterval = null;
    }
    
    // If this mirror is a placeholder, check if there's another non-placeholder mirror available
    if (isPlaceholderMirror(mirror)) {
        if (currentDetailedVideo && currentDetailedVideo.mirrors) {
            const nonPlaceholder = currentDetailedVideo.mirrors.find(m => !isPlaceholderMirror(m));
            if (nonPlaceholder && nonPlaceholder.index !== mirror.index) {
                console.log(`[Mirror Failover] Mirror ${mirror.index} is placeholder. Auto-switching to working mirror ${nonPlaceholder.index}`);
                if (mirrorSelect) mirrorSelect.value = nonPlaceholder.index;
                loadMirrorPlayer(nonPlaceholder, videoTitle);
                return;
            }
        }
        
        playerContainer.innerHTML = `
            <div class="player-placeholder" style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; min-height: 360px;">
                <div style="font-size: 3.5rem; margin-bottom: 1rem; animation: pulse 2s infinite;">⏳</div>
                <p style="color: var(--accent); font-size: 1.25rem; font-weight: 600; margin: 0 0 0.5rem 0;">Episode Not Released Yet</p>
                <p style="font-size: 0.9rem; color: var(--text-muted); max-width: 380px; margin: 0; line-height: 1.5;">This episode is currently a placeholder on the source server. The full video will play automatically once it is officially released by the subbers!</p>
            </div>
        `;
        return;
    }
    
    const activeVideo = currentDetailedVideo;
    const resumeSec = activeVideo ? getSavedResumeSeconds(activeVideo) : 0;
    const rawEmbedHtml = mirror.embedHtml || '';
    const candidateUrl = extractEmbedSrcUrl(rawEmbedHtml, mirror.embedUrl);
    const safeUrl = normalizeMirrorUrl(candidateUrl);
    const dmVideoId = isDailymotionEmbedUrl(safeUrl) ? extractDailymotionVideoId(safeUrl) : null;

    if (dmVideoId) {
        mountDailymotionPlayerWithSdk(safeUrl, dmVideoId, videoTitle, activeVideo, resumeSec);
        return;
    }

    // Archive.org direct MP4 playback for per-file URLs (instant scrubbing + native resume, with no-referrer iframe fallback)
    const iaFileMatch = safeUrl.match(/^https?:\/\/(?:www\.)?archive\.org\/embed\/([^/]+\/[^?#]+\.mp4)(?:[?#].*)?$/i);
    if (iaFileMatch) {
        const directMp4Url = `https://archive.org/download/${iaFileMatch[1]}`;
        const seekSrc = resumeSec >= 8 ? `${directMp4Url}#t=${Math.floor(resumeSec)}` : directMp4Url;
        playerContainer.innerHTML = `<video id="fa-html5-player" controls playsinline preload="auto" referrerpolicy="no-referrer" style="width:100%;height:100%;background:#000;object-fit:contain;" src="${seekSrc}"></video>`;
        const vidEl = playerContainer.querySelector('#fa-html5-player');
        if (vidEl) {
            if (resumeSec >= 8) {
                vidEl.addEventListener('loadedmetadata', () => {
                    if (vidEl.duration > resumeSec + 5 && vidEl.currentTime < 5) {
                        try { vidEl.currentTime = Math.floor(resumeSec); } catch {}
                    }
                }, { once: true });
            }
            let lastSavedAt = 0;
            vidEl.addEventListener('timeupdate', () => {
                const now = Date.now();
                if (activeVideo && now - lastSavedAt >= 4000 && vidEl.currentTime >= 5) {
                    lastSavedAt = now;
                    savePlaybackProgress(activeVideo, vidEl.currentTime, vidEl.duration || 0);
                }
            });
            vidEl.addEventListener('ended', () => {
                if (activeVideo) savePlaybackProgress(activeVideo, vidEl.duration || vidEl.currentTime, vidEl.duration || 0, true);
            });
            vidEl.addEventListener('error', () => {
                playerContainer.innerHTML = `<iframe src="${safeUrl}" referrerpolicy="no-referrer" frameborder="0" allowfullscreen allow="autoplay; fullscreen; picture-in-picture; web-share"></iframe>`;
            });
        }
        return;
    }

    // Non-Dailymotion embed: inject with normalized URL + resume/HD query support where safe
    if (rawEmbedHtml) {
        const prepared = prepareEmbedHtml(rawEmbedHtml).replace(/(<iframe\b[^>]*\bsrc\s*=\s*)(["'])([^"']+)\2/gi, (m, pre, q, u) => {
            return `${pre}${q}${applyResumeAndQualityToUrl(u, resumeSec)}${q}`;
        });
        playerContainer.innerHTML = prepared;
    } else if (safeUrl) {
        const enhancedUrl = applyResumeAndQualityToUrl(safeUrl, resumeSec);
        const refPolicy = getIframeReferrerPolicy(enhancedUrl);
        const refAttr = refPolicy ? ` referrerpolicy="${refPolicy}"` : '';
        playerContainer.innerHTML = `<iframe src="${enhancedUrl}"${refAttr} frameborder="0" allowfullscreen allow="autoplay; fullscreen; picture-in-picture; web-share"></iframe>`;
    } else {
        playerContainer.innerHTML = `<div class="player-placeholder"><p>No play method available for this server.</p></div>`;
        return;
    }

    // Attach error detection listener on the iframe
    const iframeEl = playerContainer.querySelector('iframe');
    if (iframeEl) {
        iframeEl.onerror = () => {
            console.warn(`[Iframe Error] Player failed to load for mirror ${mirror.index}`);
            switchToNextWorkingMirror("Player iframe error");
        };
    }

    appendPlayerTitleBar(videoTitle);
    if (activeVideo) {
        startFallbackPlaybackTracker(activeVideo, resumeSec);
    }
}

// Extract base series name from video title
function getSeriesName(title) {
    let cleaned = title;
    // Normalize apostrophes
    cleaned = cleaned.replace(/[\u2019’]|â\u0080\u0099|â|\?\?/g, "'");
    const parts = cleaned.split(/(?:Episode|Ep)\s*\d+/i);
    if (parts.length > 0) {
        cleaned = parts[0];
    }
    cleaned = cleaned.replace(/Season\s*\d+/i, '');
    cleaned = cleaned.replace(/S\d+/i, '');
    cleaned = cleaned.trim();
    cleaned = cleaned.replace(/[\s-–,]+$/, '').trim();
    return cleaned;
}

// Extract episode number
function getEpisodeNumber(title) {
    if (!title) return 0;
    const match = title.match(/Episode\s*(\d+(\.\d+)?)/i) || 
                  title.match(/Eps?\s*(\d+(\.\d+)?)/i) || 
                  title.match(/\bEp\.?\s*(\d+(\.\d+)?)/i) ||
                  title.match(/\bE(\d+)\b/i);
    return match ? parseFloat(match[1]) : 0;
}

// Global state for sidebar pagination
let currentPlayingIndexForSidebar = null;
let currentSidebarPage = 1;
const sidebarItemsPerPage = 20;

// Render sidebar episodes list
function renderSidebarList(currentPlayingIdx) {
    if (currentPlayingIdx !== undefined) {
        currentPlayingIndexForSidebar = currentPlayingIdx;
    }
    
    sidebarList.innerHTML = '';
    const currentVideo = allVideos[currentPlayingIndexForSidebar];
    if (!currentVideo) return;

    const seriesName = getSeriesName(currentVideo.title);
    
    // Filter related episodes from the same series
    let relatedVideos = [];
    if (seriesName) {
        relatedVideos = allVideos.filter(video => {
            return video.title.toLowerCase().includes(seriesName.toLowerCase());
        });
    }

    // Sort related videos by episode number ascending (1, 2, 3, 4 etc.)
    relatedVideos.sort((a, b) => {
        const epA = getEpisodeNumber(a.title);
        const epB = getEpisodeNumber(b.title);
        if (epA > 0 && epB > 0 && epA !== epB) {
            return epA - epB;
        }
        return (new Date(a.pubDate || 0)) - (new Date(b.pubDate || 0));
    });

    const sidebarHeading = document.querySelector('.watch-sidebar .sidebar-heading');
    let isFallback = false;
    
    // Fallback if no other related episodes are found
    if (relatedVideos.length <= 1) {
        relatedVideos = allVideos.slice(0, 100);
        isFallback = true;
    }

    // Auto-align sidebar page to the currently playing episode
    if (currentPlayingIdx !== undefined && !isFallback) {
        const playingIdxInList = relatedVideos.findIndex(v => v.link === currentVideo.link);
        if (playingIdxInList !== -1) {
            currentSidebarPage = Math.floor(playingIdxInList / sidebarItemsPerPage) + 1;
        }
    }
    
    if (sidebarHeading) {
        sidebarHeading.textContent = isFallback ? 'Latest Episodes' : 'Related Episodes';
    }
    
    // Calculate pagination details
    const totalItems = relatedVideos.length;
    const totalPages = Math.ceil(totalItems / sidebarItemsPerPage);
    
    // Ensure current page is in bounds
    if (currentSidebarPage > totalPages) currentSidebarPage = totalPages;
    if (currentSidebarPage < 1) currentSidebarPage = 1;

    // Slice for current page
    const startIdx = (currentSidebarPage - 1) * sidebarItemsPerPage;
    const endIdx = startIdx + sidebarItemsPerPage;
    const visibleRelated = relatedVideos.slice(startIdx, endIdx);
    
    visibleRelated.forEach((video) => {
        const mainIndex = allVideos.indexOf(video);
        const isCurrent = mainIndex === currentPlayingIndexForSidebar;
        
        const item = document.createElement('div');
        item.className = `sidebar-item ${isCurrent ? 'playing' : ''}`;
        
        const sanitizedTitle = sanitizeTitle(video.title);
        
        item.innerHTML = `
            <div class="sidebar-item-thumb">
                <img src="${video.thumbnail || 'logo.png'}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${sanitizedTitle}">
            </div>
            <div class="sidebar-item-details">
                <h4 class="sidebar-item-title" style="${isCurrent ? 'color: var(--accent-blue)' : ''}">${sanitizedTitle}</h4>
                <span class="sidebar-item-date">${formatDate(video.pubDate)}</span>
            </div>
        `;
        
        item.addEventListener('click', () => {
            window.location.hash = `#watch?idx=${mainIndex}`;
            currentSidebarPage = 1; // Reset to page 1 on new video click
        });
        
        sidebarList.appendChild(item);
    });

    // Render sidebar pagination controls
    renderSidebarPagination(totalPages);
}

// Render pagination buttons in watch sidebar
function renderSidebarPagination(totalPages) {
    const container = document.getElementById('sidebar-pagination');
    if (!container) return;
    container.innerHTML = '';

    // If only 1 page, don't show pagination controls
    if (totalPages <= 1) return;

    // Helper to create page button
    function createSidebarPageBtn(text, pageNum, className = '', disabled = false) {
        const btn = document.createElement('button');
        btn.className = `page-btn ${className}`;
        if (disabled) btn.classList.add('disabled');
        btn.innerHTML = text;
        btn.style.padding = '0.35rem 0.75rem';
        btn.style.fontSize = '0.8rem';
        
        if (!disabled) {
            btn.addEventListener('click', () => {
                currentSidebarPage = pageNum;
                renderSidebarList(); // Re-render sidebar list
                
                // Scroll watch sidebar section header into view smoothly
                const watchSidebar = document.querySelector('.watch-sidebar');
                if (watchSidebar) {
                    watchSidebar.scrollIntoView({ behavior: 'smooth' });
                }
            });
        }
        return btn;
    }

    // Prev Button
    container.appendChild(createSidebarPageBtn('‹', currentSidebarPage - 1, 'prev-btn', currentSidebarPage === 1));

    // Page numbers
    const maxVisiblePages = 5;
    let startPage = Math.max(1, currentSidebarPage - 2);
    let endPage = Math.min(totalPages, startPage + maxVisiblePages - 1);

    if (endPage - startPage < maxVisiblePages - 1) {
        startPage = Math.max(1, endPage - maxVisiblePages + 1);
    }

    if (startPage > 1) {
        container.appendChild(createSidebarPageBtn('1', 1, currentSidebarPage === 1 ? 'active' : ''));
        if (startPage > 2) {
            const dots = document.createElement('span');
            dots.textContent = '...';
            dots.className = 'page-dots';
            dots.style.color = 'var(--text-muted)';
            dots.style.alignSelf = 'center';
            container.appendChild(dots);
        }
    }

    for (let i = startPage; i <= endPage; i++) {
        container.appendChild(createSidebarPageBtn(i.toString(), i, currentSidebarPage === i ? 'active' : ''));
    }

    if (endPage < totalPages) {
        if (endPage < totalPages - 1) {
            const dots = document.createElement('span');
            dots.textContent = '...';
            dots.className = 'page-dots';
            dots.style.color = 'var(--text-muted)';
            dots.style.alignSelf = 'center';
            container.appendChild(dots);
        }
        container.appendChild(createSidebarPageBtn(totalPages.toString(), totalPages, currentSidebarPage === totalPages ? 'active' : ''));
    }

    // Next Button
    container.appendChild(createSidebarPageBtn('›', currentSidebarPage + 1, 'next-btn', currentSidebarPage === totalPages));
}

// Format date nicely (RFC2822 to standard locale date/time string)
function formatDate(dateStr) {
    try {
        const date = new Date(dateStr);
        if (isNaN(date.getTime())) return dateStr;
        
        const datePart = date.toLocaleDateString(undefined, { 
            month: 'short', 
            day: 'numeric', 
            year: 'numeric' 
        });
        
        const timePart = date.toLocaleTimeString(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true
        });
        
        return `${datePart} at ${timePart}`;
    } catch {
        return dateStr;
    }
}

function syncActiveNavState(filterName) {
    document.querySelectorAll('.nav-link').forEach(link => link.classList.remove('active'));
    document.querySelectorAll('.drawer-nav-link').forEach(link => link.classList.remove('active'));
    
    if (filterName === 'All') {
        if (navAll) navAll.classList.add('active');
        const dAll = document.getElementById('drawer-nav-all');
        if (dAll) dAll.classList.add('active');
    } else if (filterName === 'Anime') {
        if (navAnime) navAnime.classList.add('active');
        const dAnime = document.getElementById('drawer-nav-anime');
        if (dAnime) dAnime.classList.add('active');
    } else if (filterName === 'Favorites') {
        if (navFavorites) navFavorites.classList.add('active');
        const dFav = document.getElementById('drawer-nav-favorites');
        if (dFav) dFav.classList.add('active');
    } else if (filterName === 'History') {
        if (navHistory) navHistory.classList.add('active');
        const dHist = document.getElementById('drawer-nav-history');
        if (dHist) dHist.classList.add('active');
    }
}

const ANIME_CHARACTER_AVATARS = [
    { id: 'jinwoo', name: 'Sung Jinwoo', series: 'Solo Leveling', src: 'avatars/jinwoo.png' },
    { id: 'gojo', name: 'Satoru Gojo', series: 'Jujutsu Kaisen', src: 'avatars/gojo.png' },
    { id: 'luffy', name: 'Monkey D. Luffy', series: 'One Piece', src: 'avatars/luffy.png' },
    { id: 'tanjiro', name: 'Tanjiro Kamado', series: 'Demon Slayer', src: 'avatars/tanjiro.png' },
    { id: 'frieren', name: 'Frieren', series: 'Frieren', src: 'avatars/frieren.png' },
    { id: 'naruto', name: 'Naruto Uzumaki', series: 'Naruto', src: 'avatars/naruto.png' },
    { id: 'ichigo', name: 'Ichigo Kurosaki', series: 'Bleach', src: 'avatars/ichigo.png' },
    { id: 'levi', name: 'Levi Ackerman', series: 'Attack on Titan', src: 'avatars/levi.png' },
    { id: 'denji', name: 'Denji', series: 'Chainsaw Man', src: 'avatars/denji.png' },
    { id: 'saitama', name: 'Saitama', series: 'One Punch Man', src: 'avatars/saitama.jpg' },
    { id: 'anya', name: 'Anya Forger', series: 'Spy x Family', src: 'avatars/anya.png' },
    { id: 'maomao', name: 'Maomao', series: 'Apothecary Diaries', src: 'avatars/maomao.png' },
    { id: 'cid', name: 'Cid Kagenou', series: 'Eminence in Shadow', src: 'avatars/cid.jpg' },
    { id: 'rimuru', name: 'Rimuru Tempest', series: 'Slime', src: 'avatars/rimuru.png' },
    { id: 'kurapika', name: 'Kurapika', series: 'Hunter x Hunter', src: 'avatars/kurapika.png' },
    { id: 'killua', name: 'Killua Zoldyck', series: 'Hunter x Hunter', src: 'avatars/killua.jpg' },
    { id: 'rengoku', name: 'Kyojuro Rengoku', series: 'Demon Slayer', src: 'avatars/rengoku.png' },
    { id: 'okarun', name: 'Okarun', series: 'DanDaDan', src: 'avatars/okarun.png' },
    { id: 'xiaoyan', name: 'Xiao Yan', series: 'Battle Through the Heavens', src: 'avatars/xiaoyan.png' }
];

function resolveAvatarImageUrl(avatarVal) {
    if (!avatarVal || typeof avatarVal !== 'string') return '';
    const v = avatarVal.trim();
    const localMatch = v.match(/avatars\/([^/?#]+)$/i);
    if (localMatch) return 'avatars/' + localMatch[1];
    if (v.startsWith('http://') || v.startsWith('https://') || v.startsWith('anime/thumbnails/') || v.startsWith('thumbnails/')) {
        return v;
    }
    return '';
}

function toFirebaseAvatarUrl(avatarVal) {
    const resolved = resolveAvatarImageUrl(avatarVal);
    if (!resolved) return avatarVal || '';
    if (resolved.startsWith('avatars/')) return 'https://fallenanime.xyz/' + resolved;
    return resolved;
}

function findCharacterAvatarMeta(avatarVal) {
    const norm = resolveAvatarImageUrl(avatarVal);
    return ANIME_CHARACTER_AVATARS.find(c => c.src === norm) || null;
}

function renderUserAvatarInto(el, avatarVal, fallbackText = '👤') {
    if (!el) return;
    const imgUrl = resolveAvatarImageUrl(avatarVal);
    if (imgUrl) {
        el.innerHTML = `<img src="${escapeHtml(imgUrl)}" alt="Profile" class="char-avatar-img" onerror="this.onerror=null;this.src='logo.png';">`;
    } else {
        el.textContent = avatarVal || fallbackText;
    }
}

function buildAvatarPickerGrid(container, selectedSrc, onPick) {
    if (!container) return;
    container.innerHTML = '';
    const normSelected = resolveAvatarImageUrl(selectedSrc);
    ANIME_CHARACTER_AVATARS.forEach((char) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'char-avatar-card avatar-option' + (normSelected === char.src ? ' selected' : '');
        btn.setAttribute('data-avatar', char.src);
        btn.setAttribute('title', `${char.name} (${char.series})`);
        btn.setAttribute('aria-label', `${char.name} - ${char.series}`);
        btn.innerHTML = `
            <span class="char-avatar-thumb"><img src="${char.src}" alt="${escapeHtml(char.name)}" loading="lazy"></span>
            <span class="char-avatar-name">${escapeHtml(char.name)}</span>
        `;
        btn.addEventListener('click', () => {
            container.querySelectorAll('.char-avatar-card').forEach(o => o.classList.remove('selected'));
            btn.classList.add('selected');
            if (typeof onPick === 'function') onPick(char);
        });
        container.appendChild(btn);
    });
}

function updateDrawerAuthState(user) {
    const drawerProfile = document.getElementById('drawer-profile');
    const drawerUsername = document.getElementById('drawer-username');
    const drawerUserEmail = document.getElementById('drawer-user-email');
    const drawerUserAvatar = document.getElementById('drawer-user-avatar');
    const drawerNavFavorites = document.getElementById('drawer-nav-favorites');
    const drawerNavHistory = document.getElementById('drawer-nav-history');
    const drawerNavSync = document.getElementById('drawer-nav-sync');
    const drawerAuthBtn = document.getElementById('drawer-auth-btn');
    const drawerLogoutBtn = document.getElementById('drawer-logout-btn');

    if (user) {
        if (drawerProfile) drawerProfile.style.display = 'flex';
        if (drawerUsername) drawerUsername.textContent = user.displayName ? user.displayName : user.email.split('@')[0];
        if (drawerUserEmail) drawerUserEmail.textContent = user.email;
        if (drawerUserAvatar) {
            renderUserAvatarInto(drawerUserAvatar, user.photoURL, '👤');
        }
        if (drawerProfile && !drawerProfile.dataset.avatarBound) {
            drawerProfile.dataset.avatarBound = '1';
            drawerProfile.style.cursor = 'pointer';
            drawerProfile.title = 'Click to change anime character profile';
            drawerProfile.addEventListener('click', () => {
                if (typeof closeDrawer === 'function') closeDrawer();
                if (typeof window.openAnimeAvatarModal === 'function') window.openAnimeAvatarModal();
            });
        }
        if (drawerNavFavorites) drawerNavFavorites.style.display = 'flex';
        if (drawerNavHistory) drawerNavHistory.style.display = 'flex';
        if (drawerNavSync) {
            if (window.location.search.includes('admin=true') || window.location.hash.includes('admin')) {
                drawerNavSync.style.display = 'flex';
            } else {
                drawerNavSync.style.display = 'none';
            }
        }
        if (drawerAuthBtn) drawerAuthBtn.style.display = 'none';
        if (drawerLogoutBtn) drawerLogoutBtn.style.display = 'block';
    } else {
        if (drawerProfile) drawerProfile.style.display = 'none';
        if (drawerNavFavorites) drawerNavFavorites.style.display = 'none';
        if (drawerNavHistory) drawerNavHistory.style.display = 'none';
        if (drawerNavSync) drawerNavSync.style.display = 'none';
        if (drawerAuthBtn) drawerAuthBtn.style.display = 'block';
        if (drawerLogoutBtn) drawerLogoutBtn.style.display = 'none';
    }
}

function populateDrawerAccordions() {
    const genresContent = document.getElementById('drawer-genres-content');
    const donghuasContent = document.getElementById('drawer-donghuas-content');
    if (!genresContent || !donghuasContent) return;

    genresContent.innerHTML = '';
    donghuasContent.innerHTML = '';


    // Helper to close drawer
    const closeDrawer = () => {
        const drawer = document.getElementById('nav-drawer');
        const drawerOverlay = document.getElementById('nav-drawer-overlay');
        if (drawer) drawer.classList.remove('active');
        if (drawerOverlay) drawerOverlay.classList.remove('active');
    };

    // Helper to scroll to catalog section cleanly without overlapping fixed header
    const scrollToCatalog = () => {
        const catalogSection = document.getElementById('catalog-section');
        if (catalogSection) {
            const header = document.querySelector('.header');
            const headerHeight = header ? header.offsetHeight : 80;
            const offset = catalogSection.getBoundingClientRect().top + window.pageYOffset - headerHeight - 15;
            window.scrollTo({
                top: offset,
                behavior: 'smooth'
            });
        }
    };

    // Helper to format string to Title Case (e.g. "martial arts" -> "Martial Arts")
    const toTitleCase = (str) => {
        if (!str) return '';
        return str.split(' ').map(word => {
            if (!word) return '';
            return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
        }).join(' ');
    };

    // Build a clean, unique set of all series names first (decoded)
    const seriesNamesSet = new Set();
    const seriesListDecoded = new Set();
    const seriesThumbnails = {};
    
    allVideos.forEach(v => {
        const sName = getSeriesName(v.title);
        if (sName) {
            const decodedName = decodeHTMLEntities(sName).trim();
            if (decodedName.length > 0) {
                seriesNamesSet.add(decodedName.toLowerCase());
                seriesListDecoded.add(decodedName);
                if (!seriesThumbnails[decodedName]) {
                    seriesThumbnails[decodedName] = v.thumbnail;
                }
            }
        }
    });

    // 1. Extract Unique Genres (excluding series names, episode names, and subtitles)
    const genres = new Set();
    const REAL_GENRES = new Set([
        'action', 'adventure', 'comedy', 'cultivation', 'demon', 'demon hunter', 
        'donghua', 'drama', 'fantasy', 'game', 'historical', 'isekai', 'magic', 
        'martial arts', 'movie', 'mystery', 'ona', 'ova', 'reincarnation', 
        'romance', 'school', 'sci-fi', 'supernatural', 'special', 'slice of life', 
        'thriller', 'mecha', 'military', 'music', 'system', 'xianxia', 
        'xuanhuan', 'harem'
    ]);

    allVideos.forEach(v => {
        if (v.categories && Array.isArray(v.categories)) {
            v.categories.forEach(c => {
                if (c && typeof c === 'string' && c.trim().length > 0) {
                    const decodedTag = decodeHTMLEntities(c).trim();
                    const decodedTagLower = decodedTag.toLowerCase();
                    
                    if (decodedTag.length < 25 && 
                        !decodedTag.includes('Episode') && 
                        !decodedTag.includes('Subtitle') &&
                        REAL_GENRES.has(decodedTagLower)) {
                        genres.add(toTitleCase(decodedTag));
                    }
                }
            });
        }
    });
    
    // Convert to sorted array
    const sortedGenres = Array.from(genres).sort();
    sortedGenres.forEach(genre => {
        const btn = document.createElement('button');
        btn.className = 'drawer-sub-item';
        btn.textContent = genre;
        btn.addEventListener('click', () => {
            closeDrawer();
            // Filter by this genre
            activeFilter = genre;
            activeNavFilter = 'All';
            activeScheduleDay = null;
            document.querySelectorAll('.schedule-btn').forEach(b => b.classList.remove('active'));
            
            // Highlight active state in genre badge list
            document.querySelectorAll('.filter-badge').forEach(b => {
                if (b.textContent === genre) b.classList.add('active');
                else b.classList.remove('active');
            });
            
            applyFiltersAndSearch();
            scrollToCatalog();
        });
        genresContent.appendChild(btn);
    });

    // 2. Extract Unique Series Names (Donghuas) with Thumbnails
    const sortedSeries = Array.from(seriesListDecoded).sort();
    sortedSeries.forEach(series => {
        const card = document.createElement('div');
        card.className = 'drawer-series-card';
        
        // Thumbnail Image
        const img = document.createElement('img');
        img.src = seriesThumbnails[series] || 'logo.png';
        img.onerror = function() { handleImageError(this); };
        img.alt = series;
        img.className = 'drawer-series-thumb';
        img.loading = 'lazy';
        
        // Title Text
        const titleSpan = document.createElement('span');
        titleSpan.className = 'drawer-series-title';
        titleSpan.textContent = series;
        
        card.appendChild(img);
        card.appendChild(titleSpan);
        
        card.addEventListener('click', () => {
            closeDrawer();
            currentView = 'episodes';
            if (sortContainer) sortContainer.style.display = 'none';
            catalogHeading.textContent = 'Latest Release';
            // Set search bar to this series name and filter
            searchInput.value = series;
            activeFilter = 'All';
            activeNavFilter = 'All';
            activeScheduleDay = null;
            document.querySelectorAll('.schedule-btn').forEach(b => b.classList.remove('active'));
            
            applyFiltersAndSearch();
            scrollToCatalog();
        });
        donghuasContent.appendChild(card);
    });
}

// Set up UI Event listeners
function setupEventListeners() {
    // Search v2: Debounced live search, autocomplete dropdown & keyboard controls
    searchInput.addEventListener('input', handleSearchInputDebounced);
    searchInput.addEventListener('focus', () => {
        renderSearchSuggestions(searchInput.value);
    });
    const clearSearchBtn = document.getElementById('search-clear-btn');
    if (clearSearchBtn) {
        clearSearchBtn.addEventListener('click', () => {
            searchInput.value = '';
            updateSearchBoxControlsUI();
            applyFiltersAndSearch();
            renderSearchSuggestions('');
            searchInput.focus();
        });
    }
    searchInput.addEventListener('keydown', (e) => {
        const sugBox = document.getElementById('search-suggestions');
        const isOpen = sugBox && sugBox.style.display !== 'none';
        if (e.key === 'Escape') {
            closeSearchSuggestions();
            return;
        }
        if (isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && currentSuggestionItems.length > 0) {
            e.preventDefault();
            if (e.key === 'ArrowDown') {
                activeSuggestionIndex = (activeSuggestionIndex + 1) % currentSuggestionItems.length;
            } else {
                activeSuggestionIndex = activeSuggestionIndex <= 0 ? currentSuggestionItems.length - 1 : activeSuggestionIndex - 1;
            }
            sugBox.querySelectorAll('.search-sug-item[data-sug-idx]').forEach(el => {
                const match = parseInt(el.dataset.sugIdx, 10) === activeSuggestionIndex;
                el.classList.toggle('active', match);
                if (match) el.scrollIntoView({ block: 'nearest' });
            });
        }
    });
    document.addEventListener('click', (e) => {
        const box = document.getElementById('search-box');
        if (box && !box.contains(e.target)) {
            closeSearchSuggestions();
        }
    });
    document.addEventListener('keydown', (e) => {
        const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
        const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || (document.activeElement && document.activeElement.isContentEditable);
        if (!isTyping && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            searchInput.focus();
            searchInput.select();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            searchInput.focus();
            searchInput.select();
        }
    });
    
    // Helper to scroll to catalog section cleanly without overlapping fixed header
    const scrollToCatalog = () => {
        const catalogSection = document.getElementById('catalog-section');
        if (catalogSection) {
            const header = document.querySelector('.header');
            const headerHeight = header ? header.offsetHeight : 80;
            const offset = catalogSection.getBoundingClientRect().top + window.pageYOffset - headerHeight - 15;
            window.scrollTo({
                top: offset,
                behavior: 'smooth'
            });
        }
    };
    
    // Hamburger Menu Drawer Event Listeners
    const hamburgerBtn = document.getElementById('hamburger-menu-btn');
    const drawer = document.getElementById('nav-drawer');
    const drawerOverlay = document.getElementById('nav-drawer-overlay');
    const drawerCloseBtn = document.getElementById('nav-drawer-close-btn');
    
    const openDrawer = () => {
        if (drawer) drawer.classList.add('active');
        if (drawerOverlay) drawerOverlay.classList.add('active');
    };
    
    const closeDrawer = () => {
        if (drawer) drawer.classList.remove('active');
        if (drawerOverlay) drawerOverlay.classList.remove('active');
    };
    
    if (hamburgerBtn) hamburgerBtn.addEventListener('click', openDrawer);
    if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', closeDrawer);
    if (drawerOverlay) drawerOverlay.addEventListener('click', closeDrawer);

    const drawerNavAll = document.getElementById('drawer-nav-all');
    const drawerNavFavorites = document.getElementById('drawer-nav-favorites');
    const drawerNavHistory = document.getElementById('drawer-nav-history');
    const drawerNavSync = document.getElementById('drawer-nav-sync');
    const drawerAuthBtn = document.getElementById('drawer-auth-btn');
    const drawerLogoutBtn = document.getElementById('drawer-logout-btn');

    if (drawerNavAll) {
        drawerNavAll.addEventListener('click', (e) => {
            e.preventDefault();
            closeDrawer();
            navAll.click();
            syncActiveNavState('All');
        });
    }

    if (drawerNavAnime) {
        drawerNavAnime.addEventListener('click', (e) => {
            e.preventDefault();
            closeDrawer();
            if (navAnime) navAnime.click();
            syncActiveNavState('Anime');
        });
    }

    if (drawerNavFavorites) {
        drawerNavFavorites.addEventListener('click', (e) => {
            e.preventDefault();
            closeDrawer();
            navFavorites.click();
            syncActiveNavState('Favorites');
        });
    }

    if (drawerNavHistory) {
        drawerNavHistory.addEventListener('click', (e) => {
            e.preventDefault();
            closeDrawer();
            navHistory.click();
            syncActiveNavState('History');
        });
    }

    if (drawerNavSync) {
        drawerNavSync.addEventListener('click', (e) => {
            e.preventDefault();
            closeDrawer();
            openSyncBtn.click();
        });
    }

    if (drawerAuthBtn) {
        drawerAuthBtn.addEventListener('click', () => {
            closeDrawer();
            const authBtnHeader = document.getElementById('auth-btn');
            if (authBtnHeader) authBtnHeader.click();
        });
    }

    if (drawerLogoutBtn) {
        drawerLogoutBtn.addEventListener('click', () => {
            closeDrawer();
            const menuLogoutHeader = document.getElementById('menu-logout');
            if (menuLogoutHeader) menuLogoutHeader.click();
        });
    }

    // Release Schedule Event Listener
    const drawerNavSchedule = document.getElementById('drawer-nav-schedule');
    const scheduleModal = document.getElementById('schedule-modal');
    const scheduleModalClose = document.getElementById('schedule-modal-close');
    const scheduleList = document.getElementById('schedule-list');

    const FALLEN_RELEASE_SCHEDULE = [
        { day: 'Monday', series: [] },
        { day: 'Tuesday', series: [
            { name: 'Martial Master', time: '03:15', syncTime: '03:17' },
            { name: 'Shrouding the Heavens', time: '13:00', syncTime: '13:17' }
        ] },
        { day: 'Wednesday', series: [
            { name: 'A Will Eternal', time: '05:00', syncTime: '05:17' },
            { name: 'Throne of Seal', time: '13:00', syncTime: '13:17' }
        ] },
        { day: 'Thursday', series: [] },
        { day: 'Friday', series: [
            { name: 'The Great Ruler', time: '01:30', syncTime: '02:17' },
            { name: 'Perfect World', time: '02:30', syncTime: '03:17' },
            { name: 'Soul Land 2: The Peerless Tang Sect', time: '13:00', syncTime: '13:17' }
        ] },
        { day: 'Saturday', series: [
            { name: 'Battle Through the Heavens', time: '12:00', syncTime: '12:17' }
        ] },
        { day: 'Sunday', series: [
            { name: 'Beyond Time\'s Gaze', time: '02:30', syncTime: '03:17' },
            { name: 'Martial Master', time: '03:15', syncTime: '03:17' },
            { name: 'Tales of Herding Gods', time: '04:00', syncTime: '04:17' },
            { name: 'Renegade Immortal', time: '12:00', syncTime: '12:17' }
        ] }
    ];
    window.FALLEN_RELEASE_SCHEDULE = FALLEN_RELEASE_SCHEDULE;

    if (drawerNavSchedule && scheduleModal && scheduleList) {
        drawerNavSchedule.addEventListener('click', (e) => {
            e.preventDefault();
            closeDrawer();
            
            // Build the schedule list HTML
            const releaseSchedule = FALLEN_RELEASE_SCHEDULE;

            const now = new Date();
            const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
            const todayName = daysOfWeek[now.getDay()];

            // Helper to get local time
            const getLocalReleaseTime = (utcTimeStr) => {
                const [hours, minutes] = utcTimeStr.split(':').map(Number);
                const utcDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hours, minutes));
                return utcDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            };

            let scheduleHtml = '';
            
            // 1. Generate "Today's Releases" section first at the top
            const todaySchedule = releaseSchedule.find(item => item.day === todayName);
            if (todaySchedule && todaySchedule.series.length > 0) {
                scheduleHtml += `
                    <div class="schedule-today-box">
                        <h3 class="schedule-today-title">🔥 Uploading Today (${todayName})</h3>
                        <ul class="schedule-series-list">
                `;
                todaySchedule.series.forEach(s => {
                    const localTime = getLocalReleaseTime(s.time);
                    const localSync = getLocalReleaseTime(s.syncTime);
                    scheduleHtml += `
                        <li class="schedule-series-item" style="border-bottom: 1px solid rgba(239, 68, 68, 0.15); padding: 12px 15px; flex-wrap: wrap; gap: 8px;">
                            <span class="schedule-series-name" style="font-weight: bold; color: white;">${s.name}</span>
                            <div style="display: flex; gap: 10px; align-items: center; margin-left: auto;">
                                <span style="font-size: 0.75rem; color: var(--text-muted);">Released: <strong style="color: var(--text-normal);">${localTime}</strong></span>
                                <span class="schedule-series-time" style="background: var(--accent-red); color: white; box-shadow: 0 0 8px rgba(239, 68, 68, 0.4);">On Site: ${localSync}</span>
                            </div>
                        </li>
                    `;
                });
                scheduleHtml += `
                        </ul>
                    </div>
                `;
            } else {
                scheduleHtml += `
                    <div class="schedule-today-box" style="background: rgba(255, 255, 255, 0.02); border-color: var(--border-color); box-shadow: none; padding: 12px 15px;">
                        <h3 class="schedule-today-title" style="color: var(--text-muted);">📅 Uploading Today (${todayName})</h3>
                        <div style="font-size: 0.85rem; color: var(--text-muted); padding: 5px 0;">
                            No new episodes scheduled to release today. Check the weekly list below!
                        </div>
                    </div>
                `;
            }

            // 2. Generate weekly list below it
            releaseSchedule.forEach(item => {
                const isToday = item.day === todayName;
                const todayHeaderClass = isToday ? 'schedule-day-header today' : 'schedule-day-header';
                const todayIndicator = isToday ? '<span style="font-size: 0.75rem; background: var(--accent-red); color: white; padding: 2px 6px; border-radius: 4px; font-weight: 800; text-transform: uppercase;">Today</span>' : '';
                
                scheduleHtml += `
                    <div class="schedule-day-block">
                        <div class="${todayHeaderClass}">
                            <span>${item.day}</span>
                            ${todayIndicator}
                        </div>
                        <ul class="schedule-series-list">
                `;

                if (item.series.length > 0) {
                    item.series.forEach(s => {
                        const localTime = getLocalReleaseTime(s.time);
                        const localSync = getLocalReleaseTime(s.syncTime);
                        scheduleHtml += `
                            <li class="schedule-series-item" style="flex-wrap: wrap; gap: 8px;">
                                <span class="schedule-series-name">${s.name}</span>
                                <div style="display: flex; gap: 10px; align-items: center; margin-left: auto;">
                                    <span style="font-size: 0.75rem; color: var(--text-muted);">Released: <strong style="color: var(--text-normal);">${localTime}</strong></span>
                                    <span class="schedule-series-time">On Site: ${localSync}</span>
                                </div>
                            </li>
                        `;
                    });
                } else {
                    scheduleHtml += `
                        <li class="schedule-series-item" style="color: var(--text-muted); font-style: italic; font-size: 0.85rem; padding: 12px 15px;">
                            No releases scheduled
                        </li>
                    `;
                }

                scheduleHtml += `
                        </ul>
                    </div>
                `;
            });

            scheduleList.innerHTML = scheduleHtml;
            scheduleModal.style.display = 'flex';
        });
    }

    if (scheduleModalClose && scheduleModal) {
        scheduleModalClose.addEventListener('click', () => {
            scheduleModal.style.display = 'none';
        });
        
        // Close modal when clicking outside card
        scheduleModal.addEventListener('click', (e) => {
            if (e.target === scheduleModal) {
                scheduleModal.style.display = 'none';
            }
        });
    }

    // Drawer Accordion Toggles
    const genresToggle = document.getElementById('drawer-genres-toggle');
    const genresContent = document.getElementById('drawer-genres-content');
    const donghuasToggle = document.getElementById('drawer-donghuas-toggle');
    const donghuasContent = document.getElementById('drawer-donghuas-content');
    
    if (genresToggle && genresContent) {
        genresToggle.addEventListener('click', () => {
            genresToggle.classList.toggle('active');
            genresContent.classList.toggle('active');
        });
    }
    
    if (donghuasToggle && donghuasContent) {
        donghuasToggle.addEventListener('click', () => {
            donghuasToggle.classList.toggle('active');
            donghuasContent.classList.toggle('active');
        });
    }
    
    // Search Enter key scroll trigger / active suggestion selection
    searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            const sugBox = document.getElementById('search-suggestions');
            if (sugBox && sugBox.style.display !== 'none' && activeSuggestionIndex >= 0 && currentSuggestionItems[activeSuggestionIndex]) {
                e.preventDefault();
                openSeriesOrEpisodeFromSuggestion(currentSuggestionItems[activeSuggestionIndex]);
                return;
            }
            closeSearchSuggestions();
            saveRecentSearch(searchInput.value.trim());
            if (window.location.hash.startsWith('#watch')) {
                window.location.hash = '';
                hideWatchView();
            }
            applyFiltersAndSearch();
            if (floatingScrollDownBtn) floatingScrollDownBtn.style.display = 'flex';
            setTimeout(() => {
                scrollToCatalog();
            }, 50);
        }
    });

    // Search button click scroll trigger
    const searchBtn = document.getElementById('search-btn');
    if (searchBtn) {
        searchBtn.addEventListener('click', () => {
            closeSearchSuggestions();
            saveRecentSearch(searchInput.value.trim());
            if (window.location.hash.startsWith('#watch')) {
                window.location.hash = '';
                hideWatchView();
            }
            applyFiltersAndSearch();
            if (floatingScrollDownBtn) floatingScrollDownBtn.style.display = 'flex';
            setTimeout(() => {
                scrollToCatalog();
            }, 50);
        });
    }

    // Floating Scroll Down Button Handler
    if (floatingScrollDownBtn) {
        floatingScrollDownBtn.addEventListener('click', () => {
            window.scrollTo({
                top: document.documentElement.scrollHeight,
                behavior: 'smooth'
            });
            floatingScrollDownBtn.style.display = 'none';
        });

        // Hide when scrolled near the bottom (within 150px)
        window.addEventListener('scroll', () => {
            if (floatingScrollDownBtn.style.display === 'flex') {
                if ((window.innerHeight + window.pageYOffset) >= document.documentElement.scrollHeight - 150) {
                    floatingScrollDownBtn.style.display = 'none';
                }
            }
        });
    }
    
    // Logo / Brand clicks
    logoBtn.addEventListener('click', (e) => {
        activeSourceFilter = 'all'; updateSourcePillsUI('all'); syncActiveNavState('All');
        e.preventDefault();
        currentView = 'episodes';
        if (sortContainer) sortContainer.style.display = 'none';
        catalogHeading.textContent = 'Latest Release';
        searchInput.value = '';
        activeFilter = 'All';
        activeScheduleDay = null;
        document.querySelectorAll('.schedule-btn').forEach(b => b.classList.remove('active'));
        window.location.hash = '';
        hideWatchView();
        if (floatingScrollDownBtn) floatingScrollDownBtn.style.display = 'none';
        applyFiltersAndSearch();
    });
    
    navAll.addEventListener('click', (e) => {
        e.preventDefault();
        activeSourceFilter = 'donghua';
        updateSourcePillsUI('donghua');
        currentView = 'episodes';
        syncActiveNavState('All');
        if (sortContainer) sortContainer.style.display = 'none';
        catalogHeading.textContent = 'Latest Donghua';
        searchInput.value = '';
        activeFilter = 'All';
        activeScheduleDay = null;
        document.querySelectorAll('.schedule-btn').forEach(b => b.classList.remove('active'));
        window.location.hash = '';
        hideWatchView();
        if (floatingScrollDownBtn) floatingScrollDownBtn.style.display = 'none';
        applyFiltersAndSearch();
    });

    document.querySelectorAll('.source-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            activeSourceFilter = btn.dataset.source || 'all';
            updateSourcePillsUI(activeSourceFilter);
            currentView = 'episodes';
            if (activeSourceFilter === 'anime') {
                currentView = (catalogSort && catalogSort.value === 'episodes') ? 'episodes' : 'anime';
                syncActiveNavState('Anime');
                catalogHeading.textContent = currentView === 'anime' ? 'All Anime Series' : 'Latest Anime (Sub & HD)';
                if (sortContainer) sortContainer.style.display = 'flex';
            } else if (activeSourceFilter === 'donghua') {
                syncActiveNavState('All');
                catalogHeading.textContent = 'Latest Donghua';
                if (sortContainer) sortContainer.style.display = 'none';
            } else {
                syncActiveNavState('All');
                catalogHeading.textContent = 'Latest Release';
                if (sortContainer) sortContainer.style.display = 'none';
            }
            applyFiltersAndSearch();
        });
    });

    if (btnExploreAnime) {
        btnExploreAnime.addEventListener('click', () => {
            if (navAnime) navAnime.click();
            scrollToCatalog();
        });
    }

    if (navAnime) {
        navAnime.addEventListener('click', (e) => {
            e.preventDefault();
            activeSourceFilter = 'anime';
            updateSourcePillsUI('anime');
            currentView = (catalogSort && catalogSort.value === 'episodes') ? 'episodes' : 'anime';
            syncActiveNavState('Anime');
            if (sortContainer) sortContainer.style.display = 'flex';
            catalogHeading.textContent = currentView === 'anime' ? 'All Anime Series' : 'Latest Anime (Sub & HD)';
            searchInput.value = '';
            activeFilter = 'All';
            activeScheduleDay = null;
            document.querySelectorAll('.schedule-btn').forEach(b => b.classList.remove('active'));
            window.location.hash = '';
            hideWatchView();
            if (floatingScrollDownBtn) floatingScrollDownBtn.style.display = 'none';
            applyFiltersAndSearch();
        });
    }

    if (catalogSort) {
        catalogSort.addEventListener('change', () => {
            currentPage = 1;
            if (activeSourceFilter === 'anime') {
                currentView = (catalogSort.value === 'episodes') ? 'episodes' : 'anime';
                catalogHeading.textContent = currentView === 'anime' ? 'All Anime Series' : 'Latest Anime (Sub & HD)';
            }
            applyFiltersAndSearch();
        });
    }

    // Layout buttons
    layoutGridBtn.addEventListener('click', () => {
        if (catalogLayout === 'grid') return;
        catalogLayout = 'grid';
        layoutGridBtn.classList.add('active');
        layoutListBtn.classList.remove('active');
        renderCatalogGrid();
    });

    layoutListBtn.addEventListener('click', () => {
        if (catalogLayout === 'list') return;
        catalogLayout = 'list';
        layoutListBtn.classList.add('active');
        layoutGridBtn.classList.remove('active');
        renderCatalogGrid();
    });

    // Hash change router
    window.addEventListener('hashchange', handleHashRoute);
    
    // Modal controls
    openSyncBtn.addEventListener('click', () => {
        syncOverlay.classList.add('active');
    });
    
    closeSyncBtn.addEventListener('click', () => {
        syncOverlay.classList.remove('active');
    });
    
    syncOverlay.addEventListener('click', (e) => {
        if (e.target === syncOverlay) {
            syncOverlay.classList.remove('active');
        }
    });

    // Trigger Sync button
    triggerSyncBtn.addEventListener('click', triggerSync);

    // Load More button
    const loadMoreBtn = document.getElementById('load-more-btn');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
            currentPage++;
            renderCatalogGrid();
        });
    }

    // Chat drawer controls
    chatToggleBtn.addEventListener('click', () => {
        chatDrawer.classList.toggle('active');
    });

    chatCloseBtn.addEventListener('click', () => {
        chatDrawer.classList.remove('active');
    });
}

// Trigger background synchronization API
async function triggerSync() {
    if (isSyncing) return;
    
    const deepSyncCheckbox = document.getElementById('deep-sync-checkbox');
    const isDeepSync = deepSyncCheckbox ? deepSyncCheckbox.checked : false;
    
    logToConsole(`[Client] Initiating sync request (Mode: ${isDeepSync ? 'Deep Sync' : 'Normal Sync'})...`);
    triggerSyncBtn.disabled = true;
    triggerSyncBtn.textContent = 'Syncing...';
    
    try {
        const res = await fetch(`/api/sync?full=${isDeepSync}`);
        const data = await res.json();
        
        if (data.status === 'started' || data.status === 'running') {
            logToConsole(`[Server] ${data.message}`);
            startPollingSyncStatus();
        } else {
            logToConsole(`[Server] Unexpected status: ${data.status}. Msg: ${data.message}`);
            triggerSyncBtn.disabled = false;
            triggerSyncBtn.textContent = 'Sync New Videos Now';
        }
    } catch (error) {
        logToConsole(`[Error] Failed to connect to local server endpoint: ${error}`);
        triggerSyncBtn.disabled = false;
        triggerSyncBtn.textContent = 'Sync New Videos Now';
    }
}

// Check if a sync job is already active on page load
async function checkSyncStatusOnStart() {
    try {
        const res = await fetch('/api/sync-status');
        const data = await res.json();
        
        if (data.status === 'running') {
            logToConsole('[System] Detected active background synchronization job. Hooking up monitor...');
            startPollingSyncStatus();
        }
    } catch (e) {
        console.warn('Could not verify startup sync status:', e);
    }
}

// Dynamic Chat Viewer Counter
function initChatCounter() {
    const chatToggleSpan = document.querySelector('#chat-toggle-btn .chat-toggle-inner') || document.querySelector('#chat-toggle-btn span');
    if (!chatToggleSpan) return;

    const bubble = String.fromCodePoint(0x1F4AC);
    const userIcon = String.fromCodePoint(0x1F465);
    const renderChatBadge = (activeChatters) => {
        const countHtml = activeChatters > 0 ? `<span class="chat-count" id="chat-online-count">${userIcon} ${activeChatters}</span>` : '';
        chatToggleSpan.innerHTML = `${bubble} <span class="chat-label">FallenAnime Chat</span> ${countHtml}`;
    };
    renderChatBadge(0);

    const refreshActiveChatters = async () => {
        if (typeof db === 'undefined' || !db) return;
        try {
            const cutoff = new Date(Date.now() - 15 * 60 * 1000);
            const snap = await db.collection('chat_messages').where('timestamp', '>=', cutoff).limit(50).get();
            const uniqueUsers = new Set();
            snap.forEach(doc => {
                const d = doc.data();
                if (d && d.uid && d.uid !== 'bot_fallen') uniqueUsers.add(d.uid);
            });
            renderChatBadge(uniqueUsers.size);
        } catch (e) {}
    };
    setTimeout(refreshActiveChatters, 2500);
    setInterval(refreshActiveChatters, 60000);
}

// Start polling for sync completion
function startPollingSyncStatus() {
    isSyncing = true;
    syncBanner.style.display = 'block';
    syncStatusIndicator.innerHTML = '<span class="dot dot-orange"></span> Active (Syncing)';
    
    if (syncIntervalId) clearInterval(syncIntervalId);
    
    syncIntervalId = setInterval(async () => {
        try {
            const res = await fetch('/api/sync-status');
            const data = await res.json();
            
            // Fetch live console log from server
            try {
                const logRes = await fetch('/api/sync-log');
                const logData = await logRes.json();
                if (logData.log) {
                    consoleLog.textContent = logData.log;
                    consoleLog.scrollTop = consoleLog.scrollHeight;
                }
            } catch (logErr) {
                console.warn('Failed to fetch sync logs:', logErr);
            }
            
            if (data.status !== 'running') {
                clearInterval(syncIntervalId);
                isSyncing = false;
                syncBanner.style.display = 'none';
                triggerSyncBtn.disabled = false;
                triggerSyncBtn.textContent = 'Sync New Videos Now';
                syncStatusIndicator.innerHTML = '<span class="dot dot-green"></span> Idle (Standby)';
                
                const timeStr = new Date().toLocaleTimeString();
                lastSyncTime.textContent = timeStr;
                logToConsole(`[Sync Agent] Sync job finished with status: ${data.status.toUpperCase()} at ${timeStr}.`);
                
                // Reload catalog dynamic
                logToConsole('[System] Re-fetching videos.json to load new episodes...');
                await loadDatabase();
                logToConsole('[System] Database loaded and UI successfully refreshed!');
            }
        } catch (error) {
            console.error('Error polling sync status:', error);
        }
    }, 2000);
}

// Write to modal pseudo console logger
function logToConsole(message) {
    const line = `[${new Date().toLocaleTimeString()}] ${message}\n`;
    consoleLog.textContent += line;
    consoleLog.scrollTop = consoleLog.scrollHeight;
}

// ============================================================================
// REDESIGN HELPERS & HANDLERS
// ============================================================================

// Extract episode number from title (e.g. "Against the Gods Episode 43" -> "Ep 43")
function extractEpisodeText(title) {
    const match = title.match(/Episode\s*(\d+)/i) || title.match(/Ep\s*(\d+)/i);
    return match ? `Ep ${match[1]}` : 'Ep 1';
}

// Render the Popular Today carousel with the latest officially released episodes
function renderPopularCarousel() {
    popularCarousel.innerHTML = '';
    
    // Top trending popular Donghua series
    const popularShowKeywords = [
        { name: 'Battle Through the Heavens', kw: ['battle through the heavens', 'battle through the heaven', 'btth'] },
        { name: 'Beyond Time\'s Gaze', kw: ['beyond time', 'beyond the timescape'] },
        { name: 'A Record of Mortal\'s Journey', kw: ['mortal', 'mortals journey', 'record of mortal'] },
        { name: 'Perfect World', kw: ['perfect world', 'wanmei shijie'] },
        { name: '100,000 Years of Refining Qi', kw: ['100.000 years of refining qi', 'refining qi', '100000 years of refining qi'] },
        { name: 'Tales of Demons and Gods', kw: ['tales of demons and gods', 'tales demon'] },
        { name: 'A Good Day to Ascend', kw: ['a good day to ascend'] },
        { name: 'Soul Land 2', kw: ['soul land 2', 'peerless tang sect'] },
        { name: 'Against the Sky Supreme', kw: ['against the sky supreme', 'ni tian zhizun'] },
        { name: 'Supreme God Emperor', kw: ['supreme god emperor', 'wu shang shen di'] },
        { name: 'The Demon Hunter', kw: ['demon hunter', 'chang yuan tu'] },
        { name: 'The Great Ruler', kw: ['great ruler', 'da zhu zai'] },
        { name: 'Renegade Immortal', kw: ['renegade immortal', 'xian ni'] },
        { name: 'Swallowed Star', kw: ['swallowed star'] },
        { name: 'Martial Master', kw: ['martial master', 'wu shen zhu zai'] },
        { name: 'Against the Gods', kw: ['against the gods'] },
        { name: 'Shrouding the Heavens', kw: ['shrouding the heavens', 'zhe tian'] },
        { name: 'Big Brother', kw: ['big brother'] },
        { name: 'Throne of Seal', kw: ['throne of seal', 'shen yin wangzuo'] }
    ];
    
    const bestByShow = new Map();
    const getTotalEpOrder = (t) => {
        if (!t) return 0;
        const bracketMatch = t.match(/\[(\d+)\]/);
        if (bracketMatch) return parseInt(bracketMatch[1], 10);
        return getEpisodeNumber(t);
    };

    for (const video of allVideos) {
        const tLower = (video.title || '').toLowerCase();
        if (tLower.includes('[movie]') || tLower.includes(' movie') || tLower.includes(' pv') || tLower.includes(' preview') || tLower.includes(' trailer')) {
            continue;
        }

        for (const show of popularShowKeywords) {
            if (show.kw.some(k => tLower.includes(k))) {
                const prev = bestByShow.get(show.name);
                if (!prev) {
                    bestByShow.set(show.name, video);
                } else {
                    const prevEp = getTotalEpOrder(prev.title);
                    const curEp = getTotalEpOrder(video.title);
                    if (curEp > prevEp || (curEp === prevEp && (video._timestamp || 0) > (prev._timestamp || 0))) {
                        bestByShow.set(show.name, video);
                    }
                }
                break;
            }
        }
    }

    const popularVideos = Array.from(bestByShow.values())
        .sort((a, b) => (b._timestamp || 0) - (a._timestamp || 0))
        .slice(0, 12);
    
    if (popularVideos.length === 0) {
        popularSection.style.display = 'none';
        return;
    }
    
    popularSection.style.display = 'block';
    
    popularVideos.forEach(video => {
        const mainIndex = allVideos.indexOf(video);
        const card = document.createElement('div');
        card.className = 'popular-card';
        
        const epText = extractEpisodeText(video.title);
        const sanitizedTitle = sanitizeTitle(video.title);
        
        card.innerHTML = `
            <div class="card-thumb-wrapper">
                <img src="${video.thumbnail || 'logo.png'}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${sanitizedTitle}" loading="lazy">
                <span class="card-badge-top-left">ONA</span>
                <span class="card-badge-bottom-left">${epText}</span>
                <span class="card-badge-bottom-right">Sub</span>
            </div>
            <div class="card-details">
                <h3 class="card-title">${sanitizedTitle}</h3>
            </div>
        `;
        
        card.addEventListener('click', () => {
            window.location.hash = `#watch?idx=${mainIndex}`;
        });
        
        popularCarousel.appendChild(card);
    });
}

let activeScheduleDay = null; // null means no schedule filter active

// Set up daily schedule buttons filter
function setupScheduleButtons() {
    const scheduleBtns = document.querySelectorAll('.schedule-btn');
    
    scheduleBtns.forEach(btn => {
        // Remove existing listeners if any by cloning
        const newBtn = btn.cloneNode(true);
        btn.parentNode.replaceChild(newBtn, btn);
        
        newBtn.addEventListener('click', () => {
            const day = newBtn.getAttribute('data-day');
            
            if (day === 'Random') {
                // Pick a random episode and play it!
                if (allVideos.length > 0) {
                    const randomIdx = Math.floor(Math.random() * allVideos.length);
                    window.location.hash = `#watch?idx=${randomIdx}`;
                }
                return;
            }
            
            // Toggle active state
            if (activeScheduleDay === day) {
                activeScheduleDay = null;
                newBtn.classList.remove('active');
            } else {
                document.querySelectorAll('.schedule-btn').forEach(b => b.classList.remove('active'));
                activeScheduleDay = day;
                newBtn.classList.add('active');
            }
            
            applyFiltersAndSearch();
        });
    });
}

// Initialize User Auth & Database Connection
function initAuth() {
    const authBtn = document.getElementById('auth-btn');
    const userMenu = document.getElementById('user-menu');
    const userEmailText = document.getElementById('user-email-text');
    const userDropdown = document.getElementById('user-dropdown');
    const menuFavorites = document.getElementById('menu-favorites');
    const menuLogout = document.getElementById('menu-logout');
    const authModal = document.getElementById('auth-modal');
    const authModalClose = document.getElementById('auth-modal-close');
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const tabLoginBtn = document.getElementById('tab-login-btn');
    const tabRegisterBtn = document.getElementById('tab-register-btn');
    const tabGoogleBtn = document.getElementById('tab-google-btn');
    const loginError = document.getElementById('login-error');
    const registerError = document.getElementById('register-error');

    // 1. Initialize Firebase if config is configured
    try {
        if (typeof firebase !== 'undefined' && firebaseConfig && firebaseConfig.apiKey !== "YOUR_API_KEY") {
            firebaseApp = firebase.initializeApp(firebaseConfig);
            auth = firebase.auth();
            db = firebase.firestore();
            try { if (typeof firebase.analytics === 'function') firebase.analytics(); } catch (e) {}
            
            // Listen for authentication state changes
            auth.onAuthStateChanged(async (user) => {
                currentUser = user;
                const commentFormContainer = document.getElementById('comment-form-container');
                const commentLoginPrompt = document.getElementById('comment-login-prompt');
                const navbarUserAvatar = document.getElementById('navbar-user-avatar');
                
                if (user) {
                    // Logged in
                    if (authBtn) authBtn.style.display = 'none';
                    if (userMenu) userMenu.style.display = 'inline-block';
                    if (userEmailText) userEmailText.textContent = user.displayName ? user.displayName : user.email.split('@')[0];
                    if (navFavorites) navFavorites.style.display = 'inline-block';
                    if (navHistory) navHistory.style.display = 'inline-block';
                    if (navbarUserAvatar) {
                        renderUserAvatarInto(navbarUserAvatar, user.photoURL, '👤');
                    }
                    
                    if (commentFormContainer) commentFormContainer.style.display = 'block';
                    const commentSigninGate = document.getElementById('comment-signin-gate');
                    if (commentSigninGate) commentSigninGate.style.display = 'none';
                    if (typeof window.updateChatAuthGate === 'function') window.updateChatAuthGate(user);
                    if (!window._signupInFlight && typeof window.applyPendingAuthAvatar === 'function') {
                        await window.applyPendingAuthAvatar(user);
                    }
                    
                    // Fetch favorites and history from Firestore
                    await syncFromFirestore();
                } else {
                    // Logged out
                    if (authBtn) authBtn.style.display = 'inline-block';
                    if (userMenu) userMenu.style.display = 'none';
                    if (navFavorites) navFavorites.style.display = 'none';
                    if (navHistory) navHistory.style.display = 'none';
                    if (navbarUserAvatar) navbarUserAvatar.textContent = "👤";
                    
                    if (commentFormContainer) commentFormContainer.style.display = 'none';
                    const commentSigninGate = document.getElementById('comment-signin-gate');
                    if (commentSigninGate) commentSigninGate.style.display = 'flex';
                    if (typeof window.updateChatAuthGate === 'function') window.updateChatAuthGate(null);
                    
                    // Fall back to local storage
                    loadFromLocalStorage();
                }
                updateDrawerAuthState(user);
                applyFiltersAndSearch();
                
                // Refresh comments if watch page is currently active
                const currentVideo = getCurrentVideo();
                if (currentVideo) {
                    loadCommentsForEpisode(currentVideo.link);
                }
            });
        } else {
            // No Firebase configured, fall back to Local Storage
            loadFromLocalStorage();
            applyFiltersAndSearch();
        }
    } catch (e) {
        console.error("Firebase init error, using LocalStorage:", e);
        loadFromLocalStorage();
        applyFiltersAndSearch();
    }

    // 2. Auth Modal Event Listeners
    if (authBtn && authModal) {
        authBtn.addEventListener('click', () => {
            authModal.style.display = 'flex';
            showAuthTab('login');
        });
    }

    if (authModalClose && authModal) {
        authModalClose.addEventListener('click', () => {
            authModal.style.display = 'none';
        });
    }

    // Toggle dropdown user menu
    const userBtnEl = document.getElementById('user-btn');
    if (userBtnEl && userDropdown) {
        userBtnEl.addEventListener('click', (e) => {
            e.stopPropagation();
            userDropdown.classList.toggle('show');
        });
        
        // Hide dropdown when clicking elsewhere
        window.addEventListener('click', () => {
            userDropdown.classList.remove('show');
        });
    }

    // Tab Switching
    if (tabLoginBtn && tabRegisterBtn && tabGoogleBtn) {
        tabLoginBtn.addEventListener('click', () => showAuthTab('login'));
        tabRegisterBtn.addEventListener('click', () => showAuthTab('register'));
        tabGoogleBtn.addEventListener('click', () => {
            // Google tab triggers click on the main Google SSO button
            const btnGoogle = document.getElementById('btn-google-signin');
            if (btnGoogle) btnGoogle.click();
        });
    }

    function formatAuthErrorMessage(err) {
        const code = err && err.code ? err.code : '';
        if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
            return 'Incorrect email or password. Use Forgot password? or Create Account if you are new.';
        }
        if (code === 'auth/email-already-in-use') return 'An account with this email already exists. Please Sign In instead.';
        if (code === 'auth/invalid-email') return 'Please enter a valid email address.';
        if (code === 'auth/weak-password') return 'Password must be at least 6 characters long.';
        if (code === 'auth/too-many-requests') return 'Too many attempts. Please wait a moment and try again.';
        return (err && err.message) ? err.message : 'Authentication failed. Please try again.';
    }

    if (auth && typeof auth.getRedirectResult === 'function') {
        auth.getRedirectResult().then(async (res) => {
            if (res && res.user && typeof window.applyPendingAuthAvatar === 'function') {
                await window.applyPendingAuthAvatar(res.user);
            }
        }).catch((err) => {
            console.warn('Google redirect sign-in notice:', err);
        });
    }

    const forgotBtn = document.getElementById('btn-forgot-password');
    if (forgotBtn && loginError) {
        forgotBtn.addEventListener('click', async () => {
            const emailEl = document.getElementById('login-email');
            const email = emailEl ? emailEl.value.trim() : '';
            if (!email) {
                loginError.style.color = '';
                loginError.textContent = 'Enter your Email Address above, then click Forgot password?.';
                loginError.style.display = 'block';
                return;
            }
            if (!auth) return;
            try {
                await auth.sendPasswordResetEmail(email);
                loginError.style.color = '#4ade80';
                loginError.textContent = `Password reset email sent to ${email}. Check your inbox (and spam folder).`;
                loginError.style.display = 'block';
            } catch (err) {
                loginError.style.color = '';
                loginError.textContent = formatAuthErrorMessage(err);
                loginError.style.display = 'block';
            }
        });
    }

    // Login Form Submit
    if (loginForm && authModal && loginError) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = document.getElementById('login-email').value.trim();
            const password = document.getElementById('login-password').value;
            const submitBtn = document.getElementById('btn-login-submit');
            loginError.style.display = 'none';
            loginError.style.color = '';

            if (auth) {
                if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Signing in...'; }
                try {
                    const userCredential = await auth.signInWithEmailAndPassword(email, password);
                    const user = userCredential.user;
                    if (!window._signupInFlight && typeof window.applyPendingAuthAvatar === 'function') {
                        await window.applyPendingAuthAvatar(user);
                    }
                    authModal.style.display = 'none';
                    loginForm.reset();
                } catch (err) {
                    loginError.textContent = formatAuthErrorMessage(err);
                    loginError.style.display = 'block';
                } finally {
                    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Sign In'; }
                }
            } else {
                loginError.textContent = "Authentication server not configured. Please see settings.";
                loginError.style.display = 'block';
            }
        });
    }

    // Register Form Submit
    if (registerForm && authModal && registerError) {
        registerForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const usernameInput = document.getElementById('register-username');
            const displayName = usernameInput ? usernameInput.value.trim().slice(0, 24) : '';
            const email = document.getElementById('register-email').value.trim();
            const password = document.getElementById('register-password').value;
            const confirmPassword = document.getElementById('register-confirm-password').value;
            const submitBtn = document.getElementById('btn-register-submit');
            registerError.style.display = 'none';

            if (password !== confirmPassword) {
                registerError.textContent = "Passwords do not match!";
                registerError.style.display = 'block';
                return;
            }

            if (auth) {
                if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Creating account...'; }
                try {
                    window._signupInFlight = true;
                    const userCredential = await auth.createUserWithEmailAndPassword(email, password);
                    const user = userCredential.user;
                    if (displayName) {
                        try { await user.updateProfile({ displayName }); } catch {}
                    }
                    if (typeof window.applyChosenCharacterBeforeVerify === 'function') {
                        await window.applyChosenCharacterBeforeVerify(user, email);
                    }
                    window._signupInFlight = false;
                    if (userEmailText) userEmailText.textContent = user.displayName || user.email.split('@')[0];
                    const navAvEl = document.getElementById('navbar-user-avatar');
                    if (navAvEl) renderUserAvatarInto(navAvEl, user.photoURL, '👤');
                    updateDrawerAuthState(user);
                    user.sendEmailVerification().catch(() => {});
                    authModal.style.display = 'none';
                    registerForm.reset();
                } catch (err) {
                    registerError.textContent = formatAuthErrorMessage(err);
                    registerError.style.display = 'block';
                } finally {
                    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Create Account'; }
                }
            } else {
                registerError.textContent = "Authentication server not configured. Please see settings.";
                registerError.style.display = 'block';
            }
        });
    }

    // Logout click
    if (menuLogout) {
        menuLogout.addEventListener('click', (e) => {
            e.preventDefault();
            if (auth) {
                auth.signOut();
            } else {
                currentUser = null;
                loadFromLocalStorage();
                if (authBtn) authBtn.style.display = 'inline-block';
                if (userMenu) userMenu.style.display = 'none';
                if (navFavorites) navFavorites.style.display = 'none';
                applyFiltersAndSearch();
            }
        });
    }

    // Navigation filter for Favorites
    if (navFavorites) {
        navFavorites.addEventListener('click', (e) => {
            e.preventDefault();
            currentView = 'episodes';
            if (sortContainer) sortContainer.style.display = 'none';
            catalogHeading.textContent = 'My Favorites';
            syncActiveNavState('Favorites');
            activeNavFilter = 'Favorites';
            activeFilter = 'All';
            searchInput.value = '';
            hideWatchView();
            applyFiltersAndSearch();
        });
    }
    
    // Navigation filter for Watch History
    if (navHistory) {
        navHistory.addEventListener('click', (e) => {
            e.preventDefault();
            currentView = 'episodes';
            if (sortContainer) sortContainer.style.display = 'none';
            catalogHeading.textContent = 'Watch History';
            syncActiveNavState('History');
            activeNavFilter = 'History';
            activeFilter = 'All';
            searchInput.value = '';
            hideWatchView();
            applyFiltersAndSearch();
        });
    }
    
    if (navAll) {
        navAll.addEventListener('click', (e) => {
            e.preventDefault();
            currentView = 'episodes';
            if (sortContainer) sortContainer.style.display = 'none';
            catalogHeading.textContent = 'Latest Release';
            syncActiveNavState('All');
            activeNavFilter = 'All';
            applyFiltersAndSearch();
        });
    }

    // Favorites Menu Click
    if (menuFavorites) {
        menuFavorites.addEventListener('click', (e) => {
            e.preventDefault();
            syncActiveNavState('Favorites');
            activeNavFilter = 'Favorites';
            activeFilter = 'All';
            searchInput.value = '';
            hideWatchView();
            applyFiltersAndSearch();
        });
    }
    
    // Watch History Menu Click
    const menuHistory = document.getElementById('menu-history');
    if (menuHistory) {
        menuHistory.addEventListener('click', (e) => {
            e.preventDefault();
            syncActiveNavState('History');
            activeNavFilter = 'History';
            activeFilter = 'All';
            searchInput.value = '';
            hideWatchView();
            applyFiltersAndSearch();
        });
    }

    // Change Username click handler
    const menuChangeUsername = document.getElementById('menu-change-username');
    if (menuChangeUsername) {
        menuChangeUsername.addEventListener('click', async (e) => {
            e.preventDefault();
            if (!currentUser) {
                alert("Please Sign In to change your username!");
                return;
            }
            
            const newUsername = prompt("Enter your new username:", currentUser.displayName || currentUser.email.split('@')[0]);
            if (newUsername === null) return; // User cancelled
            
            const cleanedUsername = newUsername.trim();
            if (!cleanedUsername) {
                alert("Username cannot be empty!");
                return;
            }
            
            if (auth && currentUser) {
                try {
                    await currentUser.updateProfile({
                        displayName: cleanedUsername
                    });
                    if (userEmailText) userEmailText.textContent = cleanedUsername;
                    alert("Username updated successfully to: " + cleanedUsername);
                } catch (err) {
                    console.error("Failed to update username:", err);
                    alert("Failed to update username: " + err.message);
                }
            } else {
                alert("Authentication server not configured.");
            }
        });
    }

        // Anime Character Profile Picker (both during Sign-In/Sign-Up and standalone Avatar Modal)
    const menuChangeAvatar = document.getElementById('menu-change-avatar');
    const avatarModal = document.getElementById('avatar-modal');
    const avatarModalClose = document.getElementById('avatar-modal-close');
    const btnSaveAvatar = document.getElementById('btn-save-avatar');
    const avatarGrid = document.getElementById('avatar-grid');
    const avatarSelectedLabel = document.getElementById('avatar-selected-label');
    const authAvatarStrip = document.getElementById('auth-avatar-strip');
    const authSelectedCharLabel = document.getElementById('auth-selected-char-label');
    const navbarUserAvatar = document.getElementById('navbar-user-avatar');

    let selectedModalAvatar = '';
    let selectedAuthAvatar = '';

    function refreshAuthStripSelection(charObj) {
        selectedAuthAvatar = charObj ? charObj.src : '';
        if (authSelectedCharLabel) {
            authSelectedCharLabel.textContent = charObj ? `${charObj.name} (${charObj.series})` : 'Optional (Click to pick)';
        }
    }

    function refreshModalSelection(charObj) {
        selectedModalAvatar = charObj ? charObj.src : selectedModalAvatar;
        if (avatarSelectedLabel && charObj) {
            avatarSelectedLabel.innerHTML = `Selected: <strong style="color:#fff;">${escapeHtml(charObj.name)}</strong> (${escapeHtml(charObj.series)})`;
        }
    }

    if (authAvatarStrip) {
        buildAvatarPickerGrid(authAvatarStrip, '', (char) => {
            refreshAuthStripSelection(char);
        });
    }

    window.applyChosenCharacterBeforeVerify = async function(user, email) {
        const picked = selectedAuthAvatar;
        if (!user || !picked) return;
        safeLocalStorage.setItem('fa_pending_avatar_' + (email || '').toLowerCase(), picked);
        try {
            await user.updateProfile({ photoURL: toFirebaseAvatarUrl(picked) });
            safeLocalStorage.setItem('fa_avatar_prompted_' + user.uid, '1');
        } catch (e) {
            console.warn('Could not set initial character avatar:', e);
        }
    };

    window.applyPendingAuthAvatar = async function(user) {
        if (!user) return;
        const emailKey = 'fa_pending_avatar_' + (user.email || '').toLowerCase();
        const savedRedirect = safeLocalStorage.getItem('fa_pending_avatar_');
        const savedPending = safeLocalStorage.getItem(emailKey);
        const picked = selectedAuthAvatar || savedPending || savedRedirect || '';
        if (picked) {
            try {
                await user.updateProfile({ photoURL: toFirebaseAvatarUrl(picked) });
                safeLocalStorage.removeItem(emailKey);
                safeLocalStorage.removeItem('fa_pending_avatar_');
                safeLocalStorage.setItem('fa_avatar_prompted_' + user.uid, '1');
                if (navbarUserAvatar) renderUserAvatarInto(navbarUserAvatar, user.photoURL, '👤');
                updateDrawerAuthState(user);
            } catch (e) {
                console.warn('Failed applying picked character avatar:', e);
            }
            refreshAuthStripSelection(null);
            if (authAvatarStrip) buildAvatarPickerGrid(authAvatarStrip, '', (char) => refreshAuthStripSelection(char));
            return;
        }
        // First time logging in without choosing a character profile yet: open character selector!
        const hasCharacterAvatar = !!findCharacterAvatarMeta(user.photoURL);
        if (!hasCharacterAvatar && !safeLocalStorage.getItem('fa_avatar_prompted_' + user.uid)) {
            safeLocalStorage.setItem('fa_avatar_prompted_' + user.uid, '1');
            if (typeof window.openAnimeAvatarModal === 'function') {
                setTimeout(() => window.openAnimeAvatarModal(user), 250);
            }
        }
    };

    window.openAnimeAvatarModal = function(userOverride = null) {
        const activeUser = userOverride || currentUser;
        if (!activeUser) {
            if (authModal) {
                authModal.style.display = 'flex';
                showAuthTab('login');
            }
            return;
        }
        if (!avatarModal || !avatarGrid) return;
        const existingNorm = resolveAvatarImageUrl(activeUser.photoURL);
        const meta = findCharacterAvatarMeta(existingNorm) || ANIME_CHARACTER_AVATARS[0];
        selectedModalAvatar = meta.src;
        buildAvatarPickerGrid(avatarGrid, selectedModalAvatar, (char) => {
            refreshModalSelection(char);
        });
        refreshModalSelection(meta);
        avatarModal.style.display = 'flex';
    };

    if (menuChangeAvatar) {
        menuChangeAvatar.addEventListener('click', (e) => {
            e.preventDefault();
            if (!currentUser) {
                if (authModal) {
                    authModal.style.display = 'flex';
                    showAuthTab('login');
                }
                return;
            }
            window.openAnimeAvatarModal();
        });
    }

    if (avatarModalClose && avatarModal) {
        avatarModalClose.addEventListener('click', () => {
            avatarModal.style.display = 'none';
        });
        avatarModal.addEventListener('click', (e) => {
            if (e.target === avatarModal) avatarModal.style.display = 'none';
        });
    }

    if (btnSaveAvatar && avatarModal) {
        btnSaveAvatar.addEventListener('click', async () => {
            const targetSrc = selectedModalAvatar || ANIME_CHARACTER_AVATARS[0].src;
            if (auth && currentUser) {
                const origTxt = btnSaveAvatar.textContent;
                btnSaveAvatar.disabled = true;
                btnSaveAvatar.textContent = 'Saving...';
                try {
                    const photoUrl = toFirebaseAvatarUrl(targetSrc);
                    await currentUser.updateProfile({ photoURL: photoUrl });
                    safeLocalStorage.setItem('fa_avatar_prompted_' + currentUser.uid, '1');
                    if (navbarUserAvatar) renderUserAvatarInto(navbarUserAvatar, photoUrl, '👤');
                    updateDrawerAuthState(currentUser);
                    const curVideo = getCurrentVideo();
                    if (curVideo) loadCommentsForEpisode(curVideo.link);
                    avatarModal.style.display = 'none';
                } catch (err) {
                    console.error('Failed to update avatar:', err);
                    alert('Failed to update avatar: ' + err.message);
                } finally {
                    btnSaveAvatar.disabled = false;
                    btnSaveAvatar.textContent = origTxt;
                }
            }
        });
    }
// Favorite Button Click handler
    const favBtn = document.getElementById('favorite-btn');
    if (favBtn) {
        favBtn.addEventListener('click', () => {
            const currentVideo = getCurrentVideo();
            if (!currentVideo) return;
            
            // If Firebase is active and user is NOT logged in, open Auth modal
            if (auth && !currentUser) {
                if (authModal) {
                    authModal.style.display = 'flex';
                    showAuthTab('login');
                }
                alert("Please Sign In to save your favorites!");
                return;
            }
            
            const link = currentVideo.link;
            const index = userFavorites.indexOf(link);
            if (index > -1) {
                userFavorites.splice(index, 1);
            } else {
                userFavorites.push(link);
            }
            
            saveFavorites();
            updateFavoriteButtonState(link);
        });
    }

    // Google Sign-In button click listener (with automatic redirect fallback if popups are blocked)
    const btnGoogleSignin = document.getElementById('btn-google-signin');
    if (btnGoogleSignin) {
        btnGoogleSignin.addEventListener('click', async () => {
            if (auth) {
                const provider = new firebase.auth.GoogleAuthProvider();
                try {
                    const gRes = await auth.signInWithPopup(provider);
                    if (authModal) authModal.style.display = 'none';
                    if (gRes && gRes.user && typeof window.applyPendingAuthAvatar === 'function') {
                        await window.applyPendingAuthAvatar(gRes.user);
                    }
                } catch (err) {
                    if (err && (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment')) {
                        if (selectedAuthAvatar) safeLocalStorage.setItem('fa_pending_avatar_', selectedAuthAvatar);
                        await auth.signInWithRedirect(provider);
                        return;
                    }
                    if (err && err.code === 'auth/popup-closed-by-user') return;
                    console.error("Google SSO failed:", err);
                    if (loginError) {
                        loginError.textContent = formatAuthErrorMessage(err);
                        loginError.style.display = 'block';
                    }
                }
            } else if (loginError) {
                loginError.textContent = "Authentication server not configured.";
                loginError.style.display = 'block';
            }
        });
    }

    // Comment Sign-In gate button
    const btnCommentSignin = document.getElementById('btn-comment-signin');
    if (btnCommentSignin) {
        btnCommentSignin.addEventListener('click', () => {
            if (authModal) {
                authModal.style.display = 'flex';
                showAuthTab('login');
            }
        });
    }

    // Comment Form Submission listener (strictly requires signed-in user)
    const commentForm = document.getElementById('comment-form');
    if (commentForm) {
        commentForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!currentUser) {
                if (authModal) {
                    authModal.style.display = 'flex';
                    showAuthTab('login');
                }
                return;
            }
            const textarea = document.getElementById('comment-textarea');
            if (!textarea) return;
            const content = textarea.value.trim();
            if (!content) return;
            
            const currentVideo = getCurrentVideo();
            if (!currentVideo) return;
            
            await postCommentForEpisode(currentVideo.link, content);
            textarea.value = '';
        });
    }
}

// Show specific tab in modal
function showAuthTab(tab) {
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const tabLoginBtn = document.getElementById('tab-login-btn');
    const tabRegisterBtn = document.getElementById('tab-register-btn');
    const tabGoogleBtn = document.getElementById('tab-google-btn');
    const loginError = document.getElementById('login-error');
    const registerError = document.getElementById('register-error');

    if (tab === 'login') {
        if (tabLoginBtn) tabLoginBtn.classList.add('active');
        if (tabRegisterBtn) tabRegisterBtn.classList.remove('active');
        if (tabGoogleBtn) tabGoogleBtn.classList.remove('active');
        if (loginForm) loginForm.style.display = 'flex';
        if (registerForm) registerForm.style.display = 'none';
        if (loginError) loginError.style.display = 'none';
    } else {
        if (tabRegisterBtn) tabRegisterBtn.classList.add('active');
        if (tabLoginBtn) tabLoginBtn.classList.remove('active');
        if (tabGoogleBtn) tabGoogleBtn.classList.remove('active');
        if (registerForm) registerForm.style.display = 'flex';
        if (loginForm) loginForm.style.display = 'none';
        if (registerError) registerError.style.display = 'none';
    }
}

// Helper: Get currently playing video object
function getCurrentVideo() {
    const hash = window.location.hash;
    if (hash.startsWith('#watch?idx=')) {
        const index = parseInt(hash.split('idx=')[1]);
        if (!isNaN(index) && allVideos[index]) {
            return allVideos[index];
        }
    }
    if (hash.startsWith('#watch?anime=') && currentDetailedVideo) {
        return currentDetailedVideo;
    }
    return currentDetailedVideo || null;
}

// Save & Sync favorites list
async function saveFavorites() {
    // 1. Save to Local Storage
    safeLocalStorage.setItem('fallenanime_favorites', JSON.stringify(userFavorites));
    
    // 2. Sync to Firebase Firestore if logged in
    if (db && currentUser) {
        try {
            await db.collection('users').doc(currentUser.uid).set({
                favorites: userFavorites
            }, { merge: true });
        } catch (err) {
            console.error("Firestore favorites sync failed:", err);
        }
    }
}

// Mark an episode as watched and save
async function markEpisodeWatched(link) {
    if (!link) return;
    if (!userWatched.includes(link)) {
        userWatched.push(link);
        
        // Save locally
        safeLocalStorage.setItem('fallenanime_watched', JSON.stringify(userWatched));
        
        // Sync to Firebase
        if (db && currentUser) {
            try {
                await db.collection('users').doc(currentUser.uid).set({
                    watched: userWatched
                }, { merge: true });
            } catch (err) {
                console.error("Firestore watched history sync failed:", err);
            }
        }
        
        // Refresh catalog cards if they are rendered in the background
        const cardElements = document.querySelectorAll('.video-card');
        if (cardElements.length > 0) {
            applyFiltersAndSearch();
        }
    }
}

// Load from LocalStorage fallback
function loadFromLocalStorage() {
    const cachedFavs = safeLocalStorage.getItem('fallenanime_favorites');
    userFavorites = cachedFavs ? JSON.parse(cachedFavs) : [];
    
    const cachedWatched = safeLocalStorage.getItem('fallenanime_watched');
    userWatched = cachedWatched ? JSON.parse(cachedWatched) : [];
}

// Sync from Firestore Cloud Database
async function syncFromFirestore() {
    if (!db || !currentUser) return;
    try {
        const doc = await db.collection('users').doc(currentUser.uid).get();
        if (doc.exists) {
            const data = doc.data();
            
            // Merge local storage and cloud favorites
            const cloudFavs = data.favorites || [];
            userFavorites = Array.from(new Set([...userFavorites, ...cloudFavs]));
            
            // Merge local storage and cloud watched list
            const cloudWatched = data.watched || [];
            userWatched = Array.from(new Set([...userWatched, ...cloudWatched]));
            
            // Save merged back to Firestore & Local Storage
            await db.collection('users').doc(currentUser.uid).set({
                favorites: userFavorites,
                watched: userWatched
            }, { merge: true });
            
            safeLocalStorage.setItem('fallenanime_favorites', JSON.stringify(userFavorites));
            safeLocalStorage.setItem('fallenanime_watched', JSON.stringify(userWatched));
        } else {
            // First time login - upload current local storage to Firestore
            await db.collection('users').doc(currentUser.uid).set({
                favorites: userFavorites,
                watched: userWatched
            });
        }
    } catch (err) {
        console.error("Error fetching data from Firestore:", err);
    }
}

// Update the visual state of the Favorites button
function updateFavoriteButtonState(link) {
    const favBtn = document.getElementById('favorite-btn');
    if (!favBtn) return;
    
    const isFav = userFavorites.includes(link);
    if (isFav) {
        favBtn.classList.add('active');
        favBtn.innerHTML = `<span class="heart-icon">♥</span> Favorited`;
    } else {
        favBtn.classList.remove('active');
        favBtn.innerHTML = `<span class="heart-icon">☆</span> Favorite`;
    }
}

// Render dynamic pagination control buttons
function renderPaginationControls(totalPages) {
    const container = document.getElementById('pagination-container');
    if (!container) return;
    container.innerHTML = '';
    
    // Helper to create a page button
    function createButton(text, pageNum, className = '', disabled = false) {
        const btn = document.createElement('button');
        btn.className = `page-btn ${className}`;
        if (disabled) btn.classList.add('disabled');
        btn.innerHTML = text;
        
        if (!disabled) {
            btn.addEventListener('click', () => {
                currentPage = pageNum;
                renderCatalogGrid();
                const catSection = document.getElementById('catalog-section');
                if (catSection) {
                    const header = document.querySelector('.header');
                    const headerHeight = header ? header.offsetHeight : 80;
                    const offset = catSection.getBoundingClientRect().top + window.pageYOffset - headerHeight - 15;
                    window.scrollTo({
                        top: offset,
                        behavior: 'smooth'
                    });
                }
            });
        }
        return btn;
    }
    
    // 1. Prev Button
    container.appendChild(createButton('‹ Prev', currentPage - 1, '', currentPage === 1));
    
    // Smart page numbers display
    const range = 2; // Show active page +/- 2 pages
    
    // Always show First Page (Page 1)
    container.appendChild(createButton('1', 1, currentPage === 1 ? 'active' : ''));
    
    if (currentPage - range > 2) {
        const dots = document.createElement('span');
        dots.className = 'page-ellipsis';
        dots.textContent = '...';
        container.appendChild(dots);
    }
    
    // Middle Pages
    const start = Math.max(2, currentPage - range);
    const end = Math.min(totalPages - 1, currentPage + range);
    
    for (let i = start; i <= end; i++) {
        container.appendChild(createButton(i.toString(), i, currentPage === i ? 'active' : ''));
    }
    
    if (currentPage + range < totalPages - 1) {
        const dots = document.createElement('span');
        dots.className = 'page-ellipsis';
        dots.textContent = '...';
        container.appendChild(dots);
    }
    
    // Always show Last Page
    if (totalPages > 1) {
        container.appendChild(createButton(totalPages.toString(), totalPages, currentPage === totalPages ? 'active' : ''));
    }
    
    // 2. Next Button
    container.appendChild(createButton('Next ›', currentPage + 1, '', currentPage === totalPages));
}

// Global Firestore Comments Listener unsubscriber pointer
let commentsUnsubscribe = null;

function getSafeEpisodeCommentKey(videoLink) {
    const raw = String(videoLink || '').trim();
    if (!raw) return 'ep_default';
    let hash = 2166136261;
    for (let i = 0; i < raw.length; i++) {
        hash ^= raw.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    const slug = raw.replace(/^https?:\/\/[^/]+/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
    return `ep_${(hash >>> 0).toString(16)}_${slug}`;
}

function getCommentViewerIdentity() {
    if (!currentUser) return null;
    return {
        uid: currentUser.uid,
        username: currentUser.displayName || (currentUser.email ? currentUser.email.split('@')[0] : 'Member'),
        avatar: currentUser.photoURL || ''
    };
}

function renderCommentItems(commentsList, items, epKey, allowCloudDelete) {
    const heading = document.getElementById('comments-heading');
    if (heading) {
        heading.textContent = items.length > 0 ? `Discussion & Comments (${items.length})` : 'Discussion & Comments';
    }
    commentsList.innerHTML = '';
    if (!items || items.length === 0) {
        commentsList.innerHTML = `<p class="no-comments-prompt">No comments yet. Be the first to share your thoughts!</p>`;
        return;
    }

    const viewerIdentity = getCommentViewerIdentity();
    const myUid = viewerIdentity ? viewerIdentity.uid : '';
    items.forEach((comment) => {
        const card = document.createElement('div');
        card.className = 'comment-card';
        const uname = escapeHtml(comment.username || 'Viewer');
        let avatarHtml = '';
        const resolvedCommentAvatar = resolveAvatarImageUrl(comment.avatar);
        if (resolvedCommentAvatar) {
            avatarHtml = `<div class="comment-avatar"><img src="${escapeHtml(resolvedCommentAvatar)}" alt="Avatar" class="char-avatar-img" onerror="this.onerror=null;this.src='logo.png';"></div>`;
        } else {
            const initials = (comment.username || 'V').trim().charAt(0).toUpperCase() || 'V';
            avatarHtml = `<div class="comment-avatar">${escapeHtml(initials)}</div>`;
        }

        const tsMs = comment.createdAtMs || (comment.timestamp && comment.timestamp.seconds ? comment.timestamp.seconds * 1000 : Date.now());
        const formattedDate = new Date(tsMs).toLocaleString();
        const canDelete = comment.uid && comment.uid === myUid;

        card.innerHTML = `
            ${avatarHtml}
            <div class="comment-content">
                <div class="comment-header">
                    <span class="comment-username">${uname}</span>
                    <span class="comment-date">${formattedDate}</span>
                    ${canDelete ? `<button type="button" class="comment-delete-btn" data-doc-id="${escapeHtml(comment.id || '')}">Delete</button>` : ''}
                </div>
                <p class="comment-body">${escapeHtml(comment.body)}</p>
            </div>
        `;

        const delBtn = card.querySelector('.comment-delete-btn');
        if (delBtn) {
            delBtn.addEventListener('click', async () => {
                if (allowCloudDelete && db && comment.id && !comment.id.startsWith('local_')) {
                    try { await db.collection('chat_messages').doc(comment.id).delete(); } catch {}
                }
                const localKey = `fallenanime_ep_comments_${epKey}`;
                try {
                    const arr = JSON.parse(safeLocalStorage.getItem(localKey) || '[]').filter(x => x.id !== comment.id);
                    safeLocalStorage.setItem(localKey, JSON.stringify(arr));
                    if (!allowCloudDelete) renderCommentItems(commentsList, arr, epKey, false);
                } catch {}
            });
        }
        commentsList.appendChild(card);
    });
}

// Fetch and listen to comments for a specific episode in real-time (stored in shared Firestore chat_messages by epKey without timestamp so Live Chat stays separate)
function loadCommentsForEpisode(videoLink) {
    const commentsList = document.getElementById('comments-list');
    if (!commentsList) return;

    if (commentsUnsubscribe) {
        commentsUnsubscribe();
        commentsUnsubscribe = null;
    }

    const epKey = getSafeEpisodeCommentKey(videoLink);
    const localKey = `fallenanime_ep_comments_${epKey}`;
    const guestInput = document.getElementById('comment-guest-name');
    if (guestInput && !guestInput.value) {
        const savedNick = safeLocalStorage.getItem('chat_nickname');
        if (savedNick) guestInput.value = savedNick;
    }

    const loadLocalFallback = () => {
        let localArr = [];
        try { localArr = JSON.parse(safeLocalStorage.getItem(localKey) || '[]'); } catch { localArr = []; }
        if (!Array.isArray(localArr)) localArr = [];
        localArr.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        renderCommentItems(commentsList, localArr, epKey, false);
    };

    if (!db) {
        loadLocalFallback();
        return;
    }

    commentsList.innerHTML = `<div class="loading-comments" style="text-align: center; color: var(--text-secondary); padding: 1rem 0;">Loading comments...</div>`;

    commentsUnsubscribe = db.collection('chat_messages')
        .where('epKey', '==', epKey)
        .onSnapshot((snapshot) => {
            const list = [];
            snapshot.forEach((doc) => {
                const d = doc.data();
                if (d && d.body) list.push({ id: doc.id, ...d });
            });
            list.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
            renderCommentItems(commentsList, list, epKey, true);
        }, (error) => {
            console.warn("Cloud comments unavailable, switching to local store:", error);
            loadLocalFallback();
        });
}

// Post a new comment (strictly requires signed-in user)
async function postCommentForEpisode(videoLink, content) {
    const identity = getCommentViewerIdentity();
    if (!identity) {
        const am = document.getElementById('auth-modal');
        if (am) { am.style.display = 'flex'; showAuthTab('login'); }
        return;
    }
    const epKey = getSafeEpisodeCommentKey(videoLink);
    const noteEl = document.getElementById('comment-status-note');
    const createdAtMs = Date.now();
    const payload = {
        epKey: epKey,
        isEpComment: true,
        username: identity.username,
        uid: identity.uid,
        body: content,
        avatar: identity.avatar,
        createdAtMs: createdAtMs
    };

    if (db) {
        try {
            await db.collection('chat_messages').add(payload);
            if (noteEl) {
                noteEl.textContent = 'Comment posted!';
                setTimeout(() => { if (noteEl.textContent === 'Comment posted!') noteEl.textContent = ''; }, 2500);
            }
            return;
        } catch (err) {
            console.warn("Cloud comment write failed, saving locally:", err);
        }
    }

    const localKey = `fallenanime_ep_comments_${epKey}`;
    try {
        const arr = JSON.parse(safeLocalStorage.getItem(localKey) || '[]');
        arr.unshift({ id: 'local_' + createdAtMs, ...payload });
        safeLocalStorage.setItem(localKey, JSON.stringify(arr.slice(0, 100)));
        const commentsList = document.getElementById('comments-list');
        if (commentsList) renderCommentItems(commentsList, arr, epKey, false);
        if (noteEl) {
            noteEl.textContent = 'Saved locally!';
            setTimeout(() => { if (noteEl.textContent === 'Saved locally!') noteEl.textContent = ''; }, 2500);
        }
    } catch {}
}

// Simple HTML Escaper helper
function escapeHtml(text) {
    if (!text) return '';
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// Live Chat Room & Smart Catalog/Schedule Assistant (FallenBot)
function buildFallenBotResponse(userText) {
    const raw = (userText || '').trim();
    const textLower = raw.toLowerCase();
    const schedule = Array.isArray(window.FALLEN_RELEASE_SCHEDULE) ? window.FALLEN_RELEASE_SCHEDULE : [];
    const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const now = new Date();
    const formatUtcToLocal = (utcTimeStr) => {
        if (!utcTimeStr || !utcTimeStr.includes(':')) return utcTimeStr || '';
        const [h, m] = utcTimeStr.split(':').map(Number);
        const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, m));
        return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    const getLatestByKeyword = (kwList) => {
        const links = [];
        const seen = new Set();
        const donghuaPool = typeof allVideos !== 'undefined' && Array.isArray(allVideos) ? allVideos : [];
        const animePool = typeof allAnimeVideos !== 'undefined' && Array.isArray(allAnimeVideos) ? allAnimeVideos : [];
        const allItems = [...animePool, ...donghuaPool];
        for (const item of allItems) {
            const hay = `${item.title || ''} ${item.series || ''} ${item.seriesSlug || ''}`.toLowerCase();
            if (kwList.every(k => hay.includes(k))) {
                const key = item.seriesSlug || getSeriesName(item.title || '') || item.link;
                if (seen.has(key)) continue;
                seen.add(key);
                const label = sanitizeTitle(item.title || item.series || key);
                const hash = getVideoHashUrl(item);
                links.push({ label: `${item._isAnime ? '[Anime]' : '[Donghua]'} ${label}`, hash, pubDate: item.pubDate || '' });
                if (links.length >= 4) break;
            }
        }
        return links;
    };

    // 1. Scheduled Donghua airing/release time questions
    for (const dayEntry of schedule) {
        for (const s of (dayEntry.series || [])) {
            const sLow = s.name.toLowerCase();
            if (textLower.includes(sLow) || (sLow.includes('soul land') && textLower.includes('soul land')) || (sLow.includes('battle through') && (textLower.includes('btth') || textLower.includes('battle through')))) {
                const localRel = formatUtcToLocal(s.time);
                const localSync = formatUtcToLocal(s.syncTime);
                const matches = getLatestByKeyword(sLow.split(/[:\s]+/).filter(w => w.length > 2).slice(0, 2));
                const latestNote = matches.length > 0 ? ` Latest on site: ${matches[0].label.replace(/^\[[^\]]+\]\s*/, '')} (${formatDate(matches[0].pubDate)}).` : '';
                return {
                    text: `${s.name} airs every ${dayEntry.day} at ${localRel} (on FallenAnime around ${localSync} local time).${latestNote}`,
                    links: matches.slice(0, 2)
                };
            }
        }
    }

    // 2. Today's release schedule questions
    if (/\b(schedule|today|airing|releasing today|what.*release|when.*new)\b/i.test(textLower) && !textLower.includes('search')) {
        const todayName = daysOfWeek[now.getDay()];
        const todayObj = schedule.find(d => d.day === todayName);
        if (todayObj && todayObj.series.length > 0) {
            const listStr = todayObj.series.map(s => `${s.name} (${formatUtcToLocal(s.syncTime)})`).join(', ');
            return {
                text: `Today (${todayName}) releasing on FallenAnime: ${listStr}. Check the Latest Anime & Donghua carousels on Home too!`,
                links: []
            };
        }
        const activeDays = schedule.filter(d => d.series.length > 0).map(d => `${d.day}: ${d.series.map(x => x.name).join(', ')}`).join(' | ');
        return {
            text: `No Donghua is on today's (${todayName}) fixed broadcast slot, while Anime series sync every 15 mins! Weekly schedule: ${activeDays}`,
            links: []
        };
    }

    // 3. Player, mirror, quality, subtitles, comments, or resume help
    if (/\b(mirror|player|slow|buffer|not working|broken|black screen|quality|1080|720|sharpen|resume|subtitle|sub|dub|comment)\b/i.test(textLower)) {
        return {
            text: "Player & Mirror tips: 1) Use the Mirror dropdown above the video (or 'Switch to Next Mirror') to jump from Blogger/Vidmoly/Dailymotion anytime. 2) Use the HD Quality & Picture Crispness bar under the player for Vivid/Ultra sharpness and 1080p preference. 3) Episode progress saves automatically so you resume right where you left off!",
            links: []
        };
    }

    // 4. Recommendations by genre or general request
    if (/\b(recommend|suggest|best|top|what to watch|popular|isekai|action|cultivation|romance|mystery|new|latest)\b/i.test(textLower)) {
        const animePool = typeof allAnimeVideos !== 'undefined' && Array.isArray(allAnimeVideos) ? allAnimeVideos : [];
        const donghuaPool = typeof allVideos !== 'undefined' && Array.isArray(allVideos) ? allVideos : [];
        const latestRequested = /\b(new|latest|recent|just uploaded)\b/i.test(textLower);
        if (latestRequested && animePool.length > 0) {
            const seen = new Set();
            const picks = [];
            for (const a of animePool) {
                if (seen.has(a.seriesSlug)) continue;
                seen.add(a.seriesSlug);
                picks.push({ label: `[Anime] ${sanitizeTitle(a.title)}`, hash: getVideoHashUrl(a) });
                if (picks.length >= 4) break;
            }
            return {
                text: `Here are the latest Anime uploads out of ${animePool.length} Anime episodes (${donghuaPool.length} Donghua episodes available too):`,
                links: picks
            };
        }
        const genreKeywords = [];
        if (textLower.includes('isekai')) genreKeywords.push('isekai', 'reincarnated', 'mushoku', 'slime', 'rezero', 'shield hero');
        else if (textLower.includes('romance')) genreKeywords.push('horimiya', 'blue box', 'dress-up', 'fragrant', 'angel next door', 'happy marriage');
        else if (textLower.includes('cultivation') || textLower.includes('donghua')) genreKeywords.push('perfect world', 'renegade immortal', 'battle through', 'swallowed star', 'shrouding the heavens');
        else genreKeywords.push('solo leveling', 'frieren', 'jujutsu kaisen', 'shangri-la frontier', 'hells paradise', 'dandadan');

        const recs = [];
        const used = new Set();
        const combined = textLower.includes('donghua') || textLower.includes('cultivation') ? donghuaPool : animePool;
        for (const kw of genreKeywords) {
            const hit = combined.find(v => (`${v.title || ''} ${v.series || ''}`.toLowerCase().includes(kw)));
            if (hit && !used.has(hit.seriesSlug || hit.link)) {
                used.add(hit.seriesSlug || hit.link);
                recs.push({ label: `${hit._isAnime ? '[Anime]' : '[Donghua]'} ${sanitizeTitle(hit.title)}`, hash: getVideoHashUrl(hit) });
            }
            if (recs.length >= 4) break;
        }
        return {
            text: recs.length > 0 ? "Top picks you can watch in HD right now on FallenAnime:" : "Check out Solo Leveling, Frieren, Perfect World, and Renegade Immortal right on the homepage!",
            links: recs
        };
    }

    // 5. Greetings
    if (/^(hi|hello|hey|yo|sup|hola|salam|namaste)\b/i.test(textLower) && textLower.split(/\s+/).length <= 3) {
        const aCount = typeof allAnimeVideos !== 'undefined' ? new Set(allAnimeVideos.map(x => x.seriesSlug)).size : 0;
        const dCount = typeof allVideos !== 'undefined' ? allVideos.length : 0;
        return {
            text: `Hey there! Welcome to FallenAnime. Ask me to find any Anime (${aCount} series) or Donghua (${dCount} eps), check airing times (like "when is Perfect World"), recommend shows, or fix player issues!`,
            links: []
        };
    }

    // 6. Live catalog search fallback on meaningful words
    const cleanedSearch = textLower
        .replace(/@fallenbot|@bot/g, '')
        .replace(/\b(find|search|where is|do you have|watch|give me|show me|link for|anime|donghua|episode|ep|please|pls|can you|want to|about|the|for|and|what|is)\b/g, ' ')
        .trim();
    const tokens = cleanedSearch.split(/\s+/).filter(t => t.length >= 3).slice(0, 4);
    if (tokens.length > 0) {
        const hits = getLatestByKeyword(tokens);
        if (hits.length > 0) {
            return {
                text: `Found ${hits.length} match${hits.length > 1 ? 'es' : ''} on FallenAnime:`,
                links: hits
            };
        }
    }

    return {
        text: "I'm FallenBot! Try asking me things like: \"find Solo Leveling\", \"when does Perfect World air\", \"recommend an isekai anime\", \"latest episodes\", or \"player not working\".",
        links: []
    };
}

function initLiveChat() {
    const messagesArea = document.getElementById('chat-messages-area');
    const messageInput = document.getElementById('chat-message-input');
    const sendBtn = document.getElementById('chat-send-btn');
    const botToggleBtn = document.getElementById('chat-bot-toggle');
    const quickActions = document.getElementById('chat-quick-actions');
    const chatInputArea = document.getElementById('chat-input-area');
    const chatSigninGate = document.getElementById('chat-signin-gate');
    const btnChatSignin = document.getElementById('btn-chat-signin');

    if (!messagesArea || !messageInput || !sendBtn) return;

    window.updateChatAuthGate = (user) => {
        const isSignedIn = !!user;
        if (chatSigninGate) chatSigninGate.style.display = isSignedIn ? 'none' : 'flex';
        if (quickActions) quickActions.style.display = isSignedIn ? 'flex' : 'none';
        if (chatInputArea) chatInputArea.style.display = isSignedIn ? 'flex' : 'none';
        messageInput.disabled = !isSignedIn;
        sendBtn.disabled = !isSignedIn;
    };
    window.updateChatAuthGate(currentUser);

    if (btnChatSignin) {
        btnChatSignin.addEventListener('click', () => {
            const am = document.getElementById('auth-modal');
            if (am) {
                am.style.display = 'flex';
                showAuthTab('login');
            }
        });
    }

    let isLocalMode = false;
    let localMessages = [];
    let botEnabled = safeLocalStorage.getItem('fallenbot_enabled') !== '0';

    const syncBotToggleUi = () => {
        if (!botToggleBtn) return;
        botToggleBtn.classList.toggle('is-on', botEnabled);
        botToggleBtn.setAttribute('aria-pressed', botEnabled ? 'true' : 'false');
        botToggleBtn.textContent = botEnabled ? '🤖 Bot: ON' : '🤖 Bot: OFF';
    };
    syncBotToggleUi();

    if (botToggleBtn) {
        botToggleBtn.addEventListener('click', () => {
            botEnabled = !botEnabled;
            safeLocalStorage.setItem('fallenbot_enabled', botEnabled ? '1' : '0');
            syncBotToggleUi();
        });
    }

    function getOrCreateGuestNick() {
        let nick = safeLocalStorage.getItem('chat_nickname');
        if (!nick) {
            nick = 'Guest_' + Math.floor(Math.random() * 900 + 100);
            safeLocalStorage.setItem('chat_nickname', nick);
        }
        return nick;
    }

    function getOrCreateGuestId() {
        let gid = safeLocalStorage.getItem('chat_guest_uid');
        if (!gid) {
            gid = 'guest_' + Math.random().toString(36).substring(2, 10);
            safeLocalStorage.setItem('chat_guest_uid', gid);
        }
        return gid;
    }

    function appendMessage(username, text, timestamp, userId, isBot = false, links = [], userAvatar = '') {
        let timeStr = '';
        if (timestamp) {
            const dateObj = new Date(timestamp);
            timeStr = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }

        const myId = currentUser ? currentUser.uid : getOrCreateGuestId();
        const isSelf = !isBot && userId === myId;
        const resolvedMsgAvatar = !isBot ? resolveAvatarImageUrl(userAvatar) : '';
        const msgAvatarHtml = resolvedMsgAvatar ? `<img src="${escapeHtml(resolvedMsgAvatar)}" alt="" class="chat-msg-avatar" onerror="this.style.display='none'">` : '';

        const msgDiv = document.createElement('div');
        msgDiv.className = `chat-message${isSelf ? ' self' : ''}${isBot ? ' bot-msg' : ''}`;
        msgDiv.innerHTML = `
            <div class="chat-msg-header">
                <span class="chat-msg-user-wrap">${msgAvatarHtml}<span class="chat-msg-user" style="${isBot ? 'color: var(--accent-red, #e50914); font-weight: bold;' : ''}">${escapeHtml(username)} ${isBot ? '<span class="bot-badge" style="background: var(--accent-red, #e50914); color: #fff; font-size: 0.65rem; padding: 1px 4px; border-radius: 3px; margin-left: 4px;">BOT</span>' : ''}</span></span>
                <span class="chat-msg-time">${timeStr}</span>
            </div>
            <div class="chat-msg-body">${escapeHtml(text)}</div>
        `;

        if (Array.isArray(links) && links.length > 0) {
            const linksWrap = document.createElement('div');
            linksWrap.className = 'chat-bot-links';
            links.forEach(l => {
                if (!l || !l.hash || !String(l.hash).startsWith('#watch')) return;
                const a = document.createElement('a');
                a.className = 'chat-bot-link-btn';
                a.href = l.hash;
                a.textContent = `▶ ${l.label}`;
                a.addEventListener('click', () => {
                    if (window.innerWidth <= 768 && chatDrawer) chatDrawer.classList.remove('active');
                });
                linksWrap.appendChild(a);
            });
            if (linksWrap.children.length > 0) msgDiv.appendChild(linksWrap);
        }

        messagesArea.appendChild(msgDiv);
        messagesArea.scrollTop = messagesArea.scrollHeight;
    }

    function loadLocalMessages() {
        try {
            const stored = safeLocalStorage.getItem('local_chat_messages');
            localMessages = stored ? JSON.parse(stored) : [];
            if (!Array.isArray(localMessages)) localMessages = [];
        } catch (e) {
            localMessages = [];
        }

        messagesArea.innerHTML = '';
        if (localMessages.length === 0) {
            messagesArea.innerHTML = '<div class="chat-system-message">Welcome to FallenAnime Chat! Ask FallenBot anything or chat with viewers.</div>';
            appendMessage('FallenBot', 'Hi! Ask me for Anime/Donghua links, release schedules, recommendations, or player help anytime!', Date.now(), 'bot', true);
        } else {
            localMessages.forEach(m => {
                appendMessage(m.username, m.text, m.timestamp, m.userId, m.isBot, m.links || []);
            });
        }
    }

    function enableLocalMode() {
        isLocalMode = true;
        loadLocalMessages();
        if (typeof window.updateChatAuthGate === 'function') window.updateChatAuthGate(currentUser);
    }

    function saveLocalEntry(entry) {
        localMessages.push(entry);
        if (localMessages.length > 50) localMessages.shift();
        safeLocalStorage.setItem('local_chat_messages', JSON.stringify(localMessages));
    }

    function triggerBotResponse(userText, toFirebase = false) {
        const res = buildFallenBotResponse(userText);
        setTimeout(async () => {
            const timestamp = Date.now();
            if (toFirebase && typeof db !== 'undefined' && db) {
                try {
                    await db.collection('chat_messages').add({
                        userId: 'bot',
                        username: 'FallenBot',
                        text: res.text,
                        links: Array.isArray(res.links) ? res.links : [],
                        timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                        isBot: true
                    });
                    return;
                } catch (e) {
                    console.warn('Firestore bot reply failed, rendering locally:', e);
                }
            }
            appendMessage('FallenBot', res.text, timestamp, 'bot', true, res.links);
            saveLocalEntry({ username: 'FallenBot', text: res.text, timestamp, userId: 'bot', isBot: true, links: res.links });
        }, 350);
    }

    // 1. Initialize Firebase chat room or fallback cleanly to local mode
    if (typeof firebase === 'undefined' || !db) {
        enableLocalMode();
    } else {
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        db.collection('chat_messages')
            .where('timestamp', '>=', oneDayAgo)
            .orderBy('timestamp', 'asc')
            .onSnapshot((snapshot) => {
                messagesArea.innerHTML = '';
                let renderedCount = 0;

                snapshot.forEach((doc) => {
                    const data = doc.data();
                    if (!data || !data.text || data.isEpComment || data.epKey) return;
                    const t = data.timestamp ? (data.timestamp.toDate ? data.timestamp.toDate().getTime() : data.timestamp) : Date.now();
                    appendMessage(data.username || 'Guest', data.text, t, data.userId, !!data.isBot, Array.isArray(data.links) ? data.links : [], data.userAvatar || '');
                    renderedCount++;
                });

                if (renderedCount === 0) {
                    messagesArea.innerHTML = '<div class="chat-system-message">Start a conversation or ask FallenBot anything below!</div>';
                    appendMessage('FallenBot', 'Hello! Ask me for any Anime or Donghua series, airing schedules, recommendations, or player help.', Date.now(), 'bot', true);
                }
                messagesArea.scrollTop = messagesArea.scrollHeight;
            }, (error) => {
                console.warn('Firestore chat subscription error, switching to local mode:', error);
                enableLocalMode();
            });
    }

    // 2. Send Message Handler (strictly requires signed-in user)
    async function handleSend(overrideText = null) {
        if (!currentUser) {
            const am = document.getElementById('auth-modal');
            if (am) {
                am.style.display = 'flex';
                showAuthTab('login');
            }
            return;
        }
        const text = (typeof overrideText === 'string' ? overrideText : messageInput.value).trim();
        if (!text) return;

        const username = currentUser.displayName || currentUser.email.split('@')[0];
        const userId = currentUser.uid;
        const userAvatar = currentUser.photoURL ? toFirebaseAvatarUrl(currentUser.photoURL) : '';

        if (typeof overrideText !== 'string') messageInput.value = '';
        const timestamp = Date.now();
        const shouldReply = botEnabled || text.toLowerCase().includes('@bot') || text.toLowerCase().includes('@fallenbot');

        if (isLocalMode) {
            appendMessage(username, text, timestamp, userId, false, [], userAvatar);
            saveLocalEntry({ username, text, timestamp, userId, isBot: false, userAvatar });
            if (shouldReply) triggerBotResponse(text, false);
        } else {
            let savedToFirebase = false;
            try {
                await db.collection('chat_messages').add({
                    userId,
                    username,
                    userAvatar,
                    text,
                    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
                    isBot: false
                });
                savedToFirebase = true;

                const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
                const oldQuery = await db.collection('chat_messages').where('timestamp', '<', cutoff).limit(10).get();
                if (!oldQuery.empty) {
                    const batch = db.batch();
                    oldQuery.forEach(doc => batch.delete(doc.ref));
                    await batch.commit();
                }
            } catch (err) {
                console.warn('Failed to send chat message to Firestore, displaying locally:', err);
                appendMessage(username, text, timestamp, userId, false);
                saveLocalEntry({ username, text, timestamp, userId, isBot: false });
            }

            if (shouldReply) {
                triggerBotResponse(text, savedToFirebase);
            }
        }
    }

    sendBtn.addEventListener('click', () => handleSend());
    messageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleSend();
    });

    if (quickActions) {
        quickActions.addEventListener('click', (e) => {
            const btn = e.target.closest('.chat-quick-chip');
            if (!btn) return;
            const p = btn.getAttribute('data-prompt');
            if (p) handleSend(p);
        });
    }
}
// Reorders mirrors to strictly prioritize Dailymotion and English Sub for fast, reliable playback
function reorderMirrors(mirrors) {
    if (!mirrors || !Array.isArray(mirrors)) return [];
    
    const getScore = (mirror) => {
        const label = (mirror.label || '').toLowerCase();
        const html = (mirror.embedHtml || '').toLowerCase();
        const url = (mirror.embedUrl || '').toLowerCase();
        const fullText = `${label} ${html} ${url}`;
        
        let score = 0;
        
        const isDailymotion = fullText.includes('dailymotion') || 
                              fullText.includes('daylimotion') || 
                              fullText.includes('dmcdn') || 
                              fullText.includes('geo.dailymotion') ||
                              fullText.includes('dai.ly');

        const isEnglish = label.includes('english') || label.includes('eng') || label.includes('hardsub english') || label.includes('[eng]') || fullText.includes('english sub') || fullText.includes('eng sub');
        const isAllSub = label.includes('all sub') || label.includes('multi') || label.includes('softsub');
        const isIndo = label.includes('indonesia') || label.includes('indo') || label.includes('hardsub indonesia');
        const isAnimeHost = /blogger\.com|streamwish|vidhide|vidaraa|vidara|animegg|bysesayeveum|filemoon|vidmoly\.org|archive\.org|yurn\.online|f4splay|megaplay\.buzz/i.test(fullText);
        const isAnimeSub = !isIndo && !isEnglish && !isAllSub && (isAnimeHost || label.startsWith('sub') || label.includes('sub -') || label.includes('anitaku') || label.includes('animegg') || label.includes('dub') || /\b(omega|vtube|filemoon)\b/i.test(label));
        const isRaw = /\braw\b/i.test(label);
        
        // Priority #1: Dailymotion Player (Highest priority when playing an episode)
        if (isDailymotion) {
            if (isEnglish) {
                score += 5000; // #1 Absolute Priority: Hardsub English Dailymotion
            } else if (isAllSub) {
                score += 4500; // #2 Priority: All Sub / Multi-Sub Dailymotion (contains English subs)
            } else if (isIndo) {
                score += 1500; // #3 Dailymotion Indonesia (if only Indo is available)
            } else {
                score += 4000; // Generic / Unlabelled Dailymotion
            }
        } else if (isAnimeSub && !isRaw) {
            const isDubOnly = /\bdub\b/i.test(label) && !/\bsub\b/i.test(label);
            const langBonus = isDubOnly ? -200 : 150;
            if (fullText.includes('blogger.com')) {
                score += 3900 + langBonus;
            } else if (fullText.includes('vtbe.to')) {
                score += 3750 + langBonus;
            } else if (fullText.includes('vidaraa.cc') || fullText.includes('vidara.so') || fullText.includes('vidara.to') || fullText.includes('vidara')) {
                score += 3650 + langBonus;
            } else if (fullText.includes('embedwish') || fullText.includes('flaswish') || fullText.includes('wishfast') || fullText.includes('swdyu') || fullText.includes('swishsrv') || fullText.includes('streamwish') || fullText.includes('seekplayer') || fullText.includes('vidhide')) {
                score += 3450 + langBonus;
            } else if (fullText.includes('bysesayeveum') || fullText.includes('bysezejataos') || fullText.includes('filemoon')) {
                score += 3300 + langBonus;
            } else if (fullText.includes('animegg.org')) {
                score += 3200 + langBonus;
            } else if (fullText.includes('mixdroop.co') || fullText.includes('f4scdn') || fullText.includes('f4splay') || fullText.includes('streamsilk')) {
                score += 2700 + langBonus;
            } else if (fullText.includes('waaw.to') || fullText.includes('hqq.to')) {
                score += 1500 + langBonus;
            } else if (fullText.includes('vidmoly')) {
                score += 1600 + langBonus;
            } else {
                score += 2200 + langBonus;
            }
        } else if (isEnglish) {
            if (fullText.includes('odysee')) {
                score += 3000;
            } else if (fullText.includes('youtube') || fullText.includes('youtu.be')) {
                score += 2800;
            } else if (fullText.includes('ok.ru') || fullText.includes('videoembed')) {
                score += 2400;
            } else if (fullText.includes('streamwish') || fullText.includes('vidhide') || fullText.includes('bysesayeveum') || fullText.includes('vidaraa')) {
                score += 2400;
            } else if (fullText.includes('rumble')) {
                score += 2700;
            } else if (fullText.includes('mega.nz') || fullText.includes('mega.co') || fullText.includes('mega.io')) {
                score += 2600;
            } else if (fullText.includes('archive.org')) {
                score += 2100;
            } else {
                score += 2000;
            }
        } else if (isAllSub) {
            if (fullText.includes('odysee')) {
                score += 1800;
            } else if (fullText.includes('streamwish') || fullText.includes('vidhide') || fullText.includes('bysesayeveum')) {
                score += 1350;
            } else if (fullText.includes('rumble')) {
                score += 1600;
            } else if (fullText.includes('mega')) {
                score += 1500;
            } else {
                score += 1000;
            }
        } else if (isIndo) {
            if (fullText.includes('odysee')) {
                score += 500;
            } else if (fullText.includes('ok.ru')) {
                score += 400;
            } else if (fullText.includes('mega')) {
                score += 350;
            } else if (fullText.includes('rumble')) {
                score += 300;
            } else {
                score += 200;
            }
        } else {
            score += 100;
        }
        
        // Penalize dead/unplayable hosts so working mirrors always appear first
        if (isDeadMirrorHost(fullText)) {
            score -= 5000;
        }
        if (fullText.includes('terabox') || fullText.includes('playmogo')) {
            score -= 1500;
        }

        if (/\braw\b/i.test(label)) {
            score -= 400;
        }

        // Boost higher-resolution streams when tagged (1080p, FHD, HD, BD, 720p)
        if (/1080p|full\s*hd|\bfhd\b/i.test(fullText)) {
            score += (userPreferredQuality === '1080' ? 450 : 200);
        } else if (/\bhd\b|720p|bluray|\bbd\b|high\s*quality/i.test(fullText)) {
            score += 300;
        } else if (/360p|480p|\bsd\b/i.test(fullText) && userPreferredQuality !== '480') {
            score -= 220;
        }

        // Severely penalize placeholders
        if (isPlaceholderMirror(mirror)) {
            score -= 10000;
        }
        
        return score;
    };
    
    // Filter out known-dead/maintenance hosts whenever live alternatives exist
    const healthyOnly = mirrors.filter(m => {
        const ft = `${m.label || ''} ${m.embedHtml || ''} ${m.embedUrl || ''}`;
        return !isDeadMirrorHost(ft) && !isPlaceholderMirror(m);
    });
    const pool = healthyOnly.length > 0 ? healthyOnly : mirrors;

    // Sort mirrors by score in descending order (highest score first)
    const sorted = [...pool].sort((a, b) => getScore(b) - getScore(a));
    
    // Re-index mirrors so their options match their sorted order
    sorted.forEach((m, idx) => {
        m.index = idx + 1;
    });
    
    return sorted;
}


// ============================================================
// Dual Source Integration: Anime Catalog + Multi-Mirror Watch
// ============================================================
async function loadAnimeDatabase() {
    try {
        const bucket = window.__FA_CACHE_BUCKET || Math.floor(Date.now() / 300000);
        const prefetched = window.__FA_ANIME_FETCH;
        window.__FA_ANIME_FETCH = null;
        const res = prefetched ? await prefetched : await fetch('anime/catalog.json?v=' + bucket);
        if (!res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data)) return;

        allAnimeVideos = data.map(item => ({
            ...item,
            _isAnime: true,
            title: decodeHTMLEntities(item.title || ''),
            series: decodeHTMLEntities(item.series || ''),
            _timestamp: item.pubDate ? (Date.parse(item.pubDate) || 0) : 0
        }));
        allAnimeVideos.sort((a, b) => b._timestamp - a._timestamp);
        isAnimeCatalogLoaded = true;
        rebuildSearchIndex();

        if (dbCount) {
            dbCount.textContent = `${allVideos.length} Donghua | ${allAnimeVideos.length} Anime`;
        }

        renderPopularAnimeCarousel();
        renderHeroSpotlight();

        // Refresh active view if user clicked Anime, Favorites/History, or typed a search query
        if (activeSourceFilter !== 'donghua' || (searchInput && searchInput.value.trim()) || activeNavFilter !== 'All') {
            applyFiltersAndSearch();
        }
        if (window.location.hash.startsWith('#watch?anime=') || (!window.location.hash && window.location.search.includes('anime='))) {
            handleHashRoute();
        }
    } catch (err) {
        console.warn('Anime catalog failed to load:', err);
    }
}

function renderPopularAnimeCarousel() {
    if (!popularAnimeSection || !popularAnimeCarousel) return;
    popularAnimeCarousel.innerHTML = '';

    if (!allAnimeVideos || allAnimeVideos.length === 0) {
        popularAnimeSection.style.display = 'none';
        return;
    }

    // Showcase distinct anime series (prioritize Sub/Dub & multi-mirror releases)
    const seenSeries = new Set();
    const featured = [];
    for (const item of allAnimeVideos) {
        const key = item.seriesSlug || item.series || item.title;
        if (seenSeries.has(key)) continue;
        seenSeries.add(key);
        featured.push(item);
        if (featured.length >= 12) break;
    }

    if (featured.length === 0) {
        popularAnimeSection.style.display = 'none';
        return;
    }

    const isWatchingMode = window.location.hash.startsWith('#watch') || /[?&](?:anime|idx)=/i.test(window.location.search);
    popularAnimeSection.style.display = isWatchingMode ? 'none' : 'block';

    featured.forEach(video => {
        const card = document.createElement('div');
        card.className = 'popular-card';
        const epText = video.epNum ? `Ep ${video.epNum}` : 'Watch';
        const titleClean = sanitizeTitle(video.title);
        const isDub = /\bdub\b/i.test(video.title || '');
        const subBadge = isDub ? 'Sub & Dub' : (video.mirrorCount > 1 ? `${video.mirrorCount} Mirrors` : 'HD Sub');

        card.innerHTML = `
            <div class="card-thumb-wrapper">
                <img src="${video.thumbnail || 'logo.png'}" data-series-slug="${video.seriesSlug || ''}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${titleClean}" loading="lazy">
                <span class="card-badge-top-left card-badge-anime">ANIME</span>
                <span class="card-badge-bottom-left">${epText}</span>
                <span class="card-badge-bottom-right">${subBadge}</span>
            </div>
            <div class="card-details">
                <h3 class="card-title">${titleClean}</h3>
            </div>
        `;
        card.addEventListener('click', () => {
            window.location.hash = getVideoHashUrl(video);
        });
        popularAnimeCarousel.appendChild(card);
    });
}

async function showAnimeWatchView(seriesSlug, epNum = 0, scroll = true) {
    if (!seriesSlug) return;
    if (scroll && window._failedMirrors) {
        window._failedMirrors.clear();
    }

    let seriesData = animeSeriesCache.get(seriesSlug);
    if (!seriesData) {
        watchSection.style.display = 'block';
        scheduleSection.style.display = 'none';
        popularSection.style.display = 'none';
        if (popularAnimeSection) popularAnimeSection.style.display = 'none';
    if (heroSpotlight) heroSpotlight.style.display = 'none';
        if (playerContainer) {
            playerContainer.innerHTML = `<div class="player-placeholder"><p>Loading anime series &amp; multi-mirror players...</p></div>`;
        }
        try {
            const bucket = window.__FA_CACHE_BUCKET || Math.floor(Date.now() / 300000);
            const res = await fetch(`anime/series/${encodeURIComponent(seriesSlug)}.json?v=${bucket}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            seriesData = await res.json();
            animeSeriesCache.set(seriesSlug, seriesData);
        } catch (err) {
            console.error('Failed to load anime series JSON:', err);
            if (playerContainer) {
                playerContainer.innerHTML = `<div class="player-placeholder"><p style="color: var(--danger)">Could not load anime episode data.</p></div>`;
            }
            return;
        }
    }

    const episodes = Array.isArray(seriesData.episodes) ? [...seriesData.episodes] : [];
    episodes.sort((a, b) => (a.epNum || 0) - (b.epNum || 0));
    if (episodes.length === 0) return;

    let epObj = epNum > 0
        ? episodes.find(e => Number(e.epNum) === Number(epNum))
        : null;
    if (!epObj) epObj = episodes[episodes.length - 1];

    const sortedMirrors = reorderMirrors(epObj.mirrors || []);
    const detailedVideo = {
        _isAnime: true,
        seriesSlug,
        series: seriesData.series,
        epNum: epObj.epNum || 0,
        title: decodeHTMLEntities(epObj.title || `${seriesData.series} Episode ${epObj.epNum}`),
        link: epObj.link,
        pubDate: epObj.pubDate || seriesData.updatedAt,
        thumbnail: epObj.thumbnail || seriesData.thumbnail || 'logo.png',
        categories: seriesData.categories || ['Anime'],
        description: seriesData.description || `Watch ${seriesData.series} Episode ${epObj.epNum} in HD with multiple working mirror players.`,
        mirrors: sortedMirrors,
        downloads: epObj.downloads || []
    };
    currentDetailedVideo = detailedVideo;

    const cwSec = document.getElementById('continue-watching-section');
    if (cwSec) cwSec.style.display = 'none';
    watchSection.style.display = 'block';
    scheduleSection.style.display = 'none';
    popularSection.style.display = 'none';
    if (popularAnimeSection) popularAnimeSection.style.display = 'none';
    if (heroSpotlight) heroSpotlight.style.display = 'none';
    catalogHeading.textContent = 'Browse More Episodes';
    if (scroll) watchSection.scrollIntoView({ behavior: 'smooth' });

    const cleanTitle = sanitizeTitle(detailedVideo.title);
    document.title = `${cleanTitle} - FallenAnime`;
    watchTitle.textContent = cleanTitle;
    watchDate.textContent = `Published: ${formatDate(detailedVideo.pubDate)}`;
    watchDescription.textContent = detailedVideo.description;

    const animeBase = window.location.hostname.endsWith('fallenanime.xyz') ? 'https://fallenanime.xyz' : window.location.origin;
    const animeUrl = `${animeBase}/?anime=${encodeURIComponent(seriesSlug)}&ep=${detailedVideo.epNum || 1}`;
    const rawAnimeThumb = detailedVideo.thumbnail || 'banner.png';
    const animeThumbUrl = /^https?:\/\//i.test(rawAnimeThumb) ? rawAnimeThumb : `${animeBase}/${rawAnimeThumb.replace(/^\//, '')}`;
    const cleanAnimeDesc = detailedVideo.description.substring(0, 160).trim();
    const metaDesc = document.getElementById('meta-description'); if (metaDesc) metaDesc.setAttribute('content', cleanAnimeDesc);
    const canonicalLink = document.getElementById('link-canonical'); if (canonicalLink) canonicalLink.setAttribute('href', animeUrl);
    const ogTitle = document.getElementById('meta-og-title'); if (ogTitle) ogTitle.setAttribute('content', `${cleanTitle} - FallenAnime`);
    const ogDesc = document.getElementById('meta-og-description'); if (ogDesc) ogDesc.setAttribute('content', cleanAnimeDesc);
    const ogImage = document.getElementById('meta-og-image'); if (ogImage) ogImage.setAttribute('content', animeThumbUrl);
    const ogUrl = document.getElementById('meta-og-url'); if (ogUrl) ogUrl.setAttribute('content', animeUrl);
    const twTitle = document.getElementById('meta-tw-title'); if (twTitle) twTitle.setAttribute('content', `${cleanTitle} - FallenAnime`);
    const twDesc = document.getElementById('meta-tw-description'); if (twDesc) twDesc.setAttribute('content', cleanAnimeDesc);
    const twImage = document.getElementById('meta-tw-image'); if (twImage) twImage.setAttribute('content', animeThumbUrl);
    trackWatchAnalytics({ title: `${cleanTitle} - FallenAnime`, pathKey: `/?anime=${seriesSlug}&ep=${detailedVideo.epNum || 1}`, canonicalUrl: animeUrl, seriesSlug, epNum: detailedVideo.epNum || 1, contentType: 'anime' });
    wireWatchShareControls(cleanTitle, animeUrl);

    watchCategories.innerHTML = '';
    (detailedVideo.categories || []).forEach(c => {
        if (c && typeof c === 'string' && c.trim()) {
            const tag = document.createElement('span');
            tag.className = 'category-tag';
            tag.textContent = c.trim();
            watchCategories.appendChild(tag);
        }
    });

    mirrorSelect.innerHTML = '';
    if (sortedMirrors.length > 0) {
        sortedMirrors.forEach(mirror => {
            const opt = document.createElement('option');
            opt.value = mirror.index;
            opt.textContent = mirror.label;
            mirrorSelect.appendChild(opt);
        });
        mirrorSelect.onchange = () => {
            const m = sortedMirrors.find(x => x.index == mirrorSelect.value);
            if (m) loadMirrorPlayer(m, detailedVideo.title);
        };
        const switchBtn = document.getElementById('btn-switch-next-mirror');
        if (switchBtn) {
            switchBtn.onclick = (e) => {
                e.preventDefault();
                switchToNextWorkingMirror('User clicked switch button');
            };
        }
        loadMirrorPlayer(sortedMirrors[0], detailedVideo.title);
    } else {
        mirrorSelect.innerHTML = '<option>No mirrors found</option>';
        playerContainer.innerHTML = `<div class="player-placeholder"><p style="color: var(--danger)">No mirrors available for this episode.</p></div>`;
    }

    // Sidebar ascending episodes (1, 2, 3, 4...)
    renderAnimeSidebarList(seriesSlug, seriesData.series, seriesData.thumbnail, episodes, detailedVideo.epNum);

    // Wire Prev / List / Next buttons
    const epPrevBtn = document.getElementById('ep-prev-btn');
    const epListBtn = document.getElementById('ep-list-btn');
    const epNextBtn = document.getElementById('ep-next-btn');
    if (epPrevBtn && epListBtn && epNextBtn) {
        const newPrev = epPrevBtn.cloneNode(true);
        const newNext = epNextBtn.cloneNode(true);
        const newList = epListBtn.cloneNode(true);
        epPrevBtn.parentNode.replaceChild(newPrev, epPrevBtn);
        epNextBtn.parentNode.replaceChild(newNext, epNextBtn);
        epListBtn.parentNode.replaceChild(newList, epListBtn);

        const curIdx = episodes.findIndex(e => Number(e.epNum) === Number(detailedVideo.epNum));
        const nextEp = curIdx >= 0 ? episodes[curIdx + 1] : null;
        const prevEp = curIdx > 0 ? episodes[curIdx - 1] : null;
        newNext.disabled = !nextEp;
        newPrev.disabled = !prevEp;
        if (nextEp) newNext.onclick = () => { window.location.hash = `#watch?anime=${encodeURIComponent(seriesSlug)}&ep=${nextEp.epNum}`; };
        if (prevEp) newPrev.onclick = () => { window.location.hash = `#watch?anime=${encodeURIComponent(seriesSlug)}&ep=${prevEp.epNum}`; };
        newList.onclick = () => {
            const sb = document.querySelector('.watch-sidebar');
            if (sb) sb.scrollIntoView({ behavior: 'smooth' });
        };
    }

    if (detailedVideo.link) {
        markEpisodeWatched(detailedVideo.link);
        updateFavoriteButtonState(detailedVideo.link);
        loadCommentsForEpisode(detailedVideo.link);
    }
}

function renderAnimeSidebarList(seriesSlug, seriesTitle, seriesThumb, episodes, currentEpNum) {
    if (!sidebarList) return;
    sidebarList.innerHTML = '';
    const sidebarHeading = document.querySelector('.watch-sidebar .sidebar-heading');
    if (sidebarHeading) sidebarHeading.textContent = `${seriesTitle} Episodes`;

    const pag = document.getElementById('sidebar-pagination');
    if (pag) pag.innerHTML = '';

    episodes.forEach(ep => {
        const isCurrent = Number(ep.epNum) === Number(currentEpNum);
        const item = document.createElement('div');
        item.className = `sidebar-item ${isCurrent ? 'playing' : ''}`;
        const sanitizedTitle = sanitizeTitle(decodeHTMLEntities(ep.title || `${seriesTitle} Episode ${ep.epNum}`));
        const epProg = getProgressForVideo({ _isAnime: true, seriesSlug, epNum: ep.epNum, link: ep.link, title: sanitizedTitle });
        const pct = epProg && epProg.duration > 0 ? Math.min(100, Math.round((epProg.currentTime / epProg.duration) * 100)) : (epProg && epProg.currentTime >= 8 ? Math.min(95, Math.round((epProg.currentTime / 1440) * 100)) : 0);
        const progLabel = epProg && epProg.completed ? ' - Watched' : (epProg && epProg.currentTime >= 8 ? ` - Resume ${formatTimeMMSS(epProg.currentTime)}` : '');
        const progBar = pct > 0 ? `<div class="sidebar-progress-track"><div class="sidebar-progress-fill" style="width:${pct}%"></div></div>` : '';
        item.innerHTML = `
            <div class="sidebar-item-thumb">
                <img src="${ep.thumbnail || seriesThumb || 'logo.png'}" data-series-slug="${seriesSlug || ''}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${sanitizedTitle}">
            </div>
            <div class="sidebar-item-details">
                <h4 class="sidebar-item-title" style="${isCurrent ? 'color: var(--accent-blue)' : ''}">${sanitizedTitle}</h4>
                <span class="sidebar-item-date">${formatDate(ep.pubDate)}${progLabel}</span>
                ${progBar}
            </div>
        `;
        item.addEventListener('click', () => {
            window.location.hash = `#watch?anime=${encodeURIComponent(seriesSlug)}&ep=${ep.epNum}`;
        });
        sidebarList.appendChild(item);
    });
}


let heroSpotlightTimer = null;
let heroSpotlightIdx = 0;

function renderHeroSpotlight() {
    if (!heroSpotlight) return;
    const picks = [];

    // Pick top featured Anime & Donghua releases with valid covers
    const preferredAnime = ['black-clover-season-2', 'blue-box-season-2', 'dragon-ball-super-beerus', 'tokyo-revengers-war-of-the-three-titans-arc', 'psyren'];
    for (const slug of preferredAnime) {
        const hit = allAnimeVideos.find(v => v.seriesSlug === slug && v.thumbnail);
        if (hit) picks.push(hit);
        if (picks.length >= 3) break;
    }

    const preferredDonghua = ['swallowed star', 'battle through the heavens', 'against the gods', 'renegade immortal', 'shrouding the heavens'];
    for (const kw of preferredDonghua) {
        const hit = allVideos.find(v => v.title && v.title.toLowerCase().includes(kw) && v.thumbnail && !v.title.toLowerCase().includes('pv'));
        if (hit) picks.push(hit);
        if (picks.length >= 6) break;
    }

    if (picks.length === 0 && allVideos.length > 0) {
        picks.push(allVideos[0]);
    }
    if (picks.length === 0) return;

    heroSpotlight.dataset.ready = '1';
    if (window.location.hash.startsWith('#watch')) {
        heroSpotlight.style.display = 'none';
        return;
    }
    heroSpotlight.style.display = 'block';

    const drawSlide = (idx) => {
        heroSpotlightIdx = ((idx % picks.length) + picks.length) % picks.length;
        const item = picks[heroSpotlightIdx];
        const isAnime = !!item._isAnime;
        const titleClean = sanitizeTitle(item.title);
        const typeLabel = isAnime
            ? `ANIME FEATURED ${String.fromCharCode(0x2022)} ${item.mirrorCount || 6}+ HD MIRRORS`
            : `DONGHUA FEATURED ${String.fromCharCode(0x2022)} DAILYMOTION HD`;
        const epTag = isAnime && item.epNum ? `Episode ${item.epNum}` : (extractEpisodeText(item.title) || 'Latest');
        const subTag = /\bdub\b/i.test(item.title || '') ? 'Sub & Dub' : 'Eng Sub';
        const watchHash = getVideoHashUrl(item);

        const dotsHtml = picks.map((_, i) =>
            `<button type="button" class="hero-dot ${i === heroSpotlightIdx ? 'active' : ''}" data-slide="${i}" aria-label="Slide ${i + 1}"></button>`
        ).join('');

        heroSpotlight.innerHTML = `
            <div class="hero-card ${isAnime ? 'is-anime' : 'is-donghua'}">
                <div class="hero-backdrop" style="background-image: url('${item.thumbnail || 'logo.png'}');"></div>
                <div class="hero-scrim"></div>
                <div class="hero-content">
                    <div class="hero-info">
                        <span class="hero-pill ${isAnime ? 'anime' : 'donghua'}">${typeLabel}</span>
                        <h1 class="hero-title">${titleClean}</h1>
                        <div class="hero-meta-row">
                            <span class="hero-meta-chip">${epTag}</span>
                            <span class="hero-meta-chip">${subTag}</span>
                            <span class="hero-meta-chip">Instant Auto-Failover</span>
                        </div>
                        <div class="hero-actions">
                            <a href="${watchHash}" class="hero-play-btn">${String.fromCharCode(0x25B6)} Watch Now</a>
                            <button type="button" class="hero-next-btn" id="hero-next-slide" aria-label="Next featured title">Next Spotlight &rarr;</button>
                        </div>
                    </div>
                    <div class="hero-poster-wrap">
                        <img src="${item.thumbnail || 'logo.png'}" data-series-slug="${item.seriesSlug || ''}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${titleClean}">
                    </div>
                </div>
                <div class="hero-dots">${dotsHtml}</div>
            </div>
        `;

        const nextBtn = heroSpotlight.querySelector('#hero-next-slide');
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                drawSlide(heroSpotlightIdx + 1);
                resetHeroTimer();
            });
        }
        heroSpotlight.querySelectorAll('.hero-dot').forEach(btn => {
            btn.addEventListener('click', () => {
                drawSlide(parseInt(btn.dataset.slide, 10) || 0);
                resetHeroTimer();
            });
        });
    };

    const resetHeroTimer = () => {
        if (heroSpotlightTimer) clearInterval(heroSpotlightTimer);
        heroSpotlightTimer = setInterval(() => {
            if (!window.location.hash.startsWith('#watch') && heroSpotlight.style.display !== 'none') {
                drawSlide(heroSpotlightIdx + 1);
            }
        }, 7000);
    };

    drawSlide(heroSpotlightIdx);
    resetHeroTimer();
}
// ============================================================
// Playback Resume, Continue Watching & Video Quality Enhancer (v3.5.0)
// ============================================================
const PROGRESS_STORAGE_KEY = 'fallenanime_playback_progress';
const SERIES_RESUME_KEY = 'fallenanime_series_resume';
const QUALITY_PREF_KEY = 'fallenanime_stream_quality';

let playbackProgressMap = {};
let seriesResumeMap = {};
let userPreferredQuality = '1080';
let activeDmPlayer = null;
let activeWatchTimerId = null;
let activeWatchState = null;
const dmSdkPromises = {};
let lastProgressWriteAt = 0;
let isMessageListenerAttached = false;

function loadPlaybackProgress() {
    try {
        const rawProg = safeLocalStorage.getItem(PROGRESS_STORAGE_KEY);
        playbackProgressMap = rawProg ? JSON.parse(rawProg) : {};
        if (!playbackProgressMap || typeof playbackProgressMap !== 'object') playbackProgressMap = {};
    } catch {
        playbackProgressMap = {};
    }
    try {
        const rawSeries = safeLocalStorage.getItem(SERIES_RESUME_KEY);
        seriesResumeMap = rawSeries ? JSON.parse(rawSeries) : {};
        if (!seriesResumeMap || typeof seriesResumeMap !== 'object') seriesResumeMap = {};
    } catch {
        seriesResumeMap = {};
    }
    const q = safeLocalStorage.getItem(QUALITY_PREF_KEY);
    if (q === '1080' || q === '720' || q === '480') userPreferredQuality = q;
}

function persistPlaybackProgressMap() {
    try {
        const entries = Object.values(playbackProgressMap);
        if (entries.length > 180) {
            entries.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            const trimmed = {};
            entries.slice(0, 180).forEach(item => {
                if (item && item.key) trimmed[item.key] = item;
            });
            playbackProgressMap = trimmed;
        }
        safeLocalStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(playbackProgressMap));
        safeLocalStorage.setItem(SERIES_RESUME_KEY, JSON.stringify(seriesResumeMap));
    } catch (e) {
        console.warn('Could not persist playback progress:', e);
    }
}

function getEpisodeProgressKey(video) {
    if (!video) return '';
    if (video._isAnime && video.seriesSlug) {
        return `anime::${video.seriesSlug}::${video.epNum || 0}`;
    }
    return video.link || video.title || '';
}

function getSeriesResumeKeyFromInfo(isAnime, seriesSlug, nameOrTitle) {
    if (isAnime && seriesSlug) return `anime::${seriesSlug}`;
    const sName = getSeriesName(nameOrTitle || '').toLowerCase().trim();
    return sName ? `donghua::${sName}` : '';
}

function getProgressForVideo(video) {
    if (!video) return null;
    const k = getEpisodeProgressKey(video);
    if (k && playbackProgressMap[k]) return playbackProgressMap[k];
    if (video.link && playbackProgressMap[video.link]) return playbackProgressMap[video.link];
    return null;
}

function getSavedResumeSeconds(video) {
    try {
        const sp = new URLSearchParams(window.location.search);
        const hq = window.location.hash.includes('?') ? new URLSearchParams(window.location.hash.split('?')[1]) : null;
        const sharedT = parseInt(sp.get('t') || (hq ? hq.get('t') : '') || '0', 10);
        if (!isNaN(sharedT) && sharedT >= 8 && !window._sharedTimestampApplied) {
            window._sharedTimestampApplied = true;
            return sharedT;
        }
    } catch (e) {}
    const entry = getProgressForVideo(video);
    if (!entry || entry.completed) return 0;
    const sec = Number(entry.currentTime) || 0;
    const dur = Number(entry.duration) || 0;
    if (sec < 8) return 0;
    if (dur > 60 && sec / dur >= 0.94) return 0;
    return Math.floor(sec);
}

function formatTimeMMSS(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function getCardProgressOverlayHtml(video) {
    const prog = getProgressForVideo(video);
    if (!prog) return '';
    const sec = Math.floor(Number(prog.currentTime) || 0);
    const dur = Number(prog.duration) || 0;
    if (prog.completed) {
        return `<div class="card-progress-track"><div class="card-progress-fill" style="width:100%"></div></div>`;
    }
    if (sec < 8) return '';
    const pct = dur > 0 ? Math.min(98, Math.max(4, Math.round((sec / dur) * 100))) : Math.min(92, Math.max(6, Math.round((sec / 1440) * 100)));
    return `
        <span class="card-badge-resume">Resume ${formatTimeMMSS(sec)}</span>
        <div class="card-progress-track"><div class="card-progress-fill" style="width:${pct}%"></div></div>
    `;
}

function savePlaybackProgress(video, currentTime, duration = 0, exactTracking = false, forceFlush = false) {
    if (!video) return;
    const key = getEpisodeProgressKey(video);
    if (!key) return;

    const prev = playbackProgressMap[key] || {};
    const sec = Math.max(0, Math.floor(Number(currentTime) || 0));
    const dur = Math.max(0, Math.floor(Number(duration) || Number(prev.duration) || 0));
    const completed = dur > 60 ? (sec / dur >= 0.92) : Boolean(prev.completed && sec === 0 ? false : prev.completed);

    let hashUrl = prev.hash || '';
    if (video._isAnime && video.seriesSlug) {
        hashUrl = `#watch?anime=${encodeURIComponent(video.seriesSlug)}&ep=${video.epNum || 0}`;
    } else if (typeof allVideos !== 'undefined') {
        const idx = allVideos.findIndex(v => v.link === video.link || v.title === video.title);
        if (idx >= 0) hashUrl = `#watch?idx=${idx}`;
        else if (window.location.hash.startsWith('#watch')) hashUrl = window.location.hash;
    }

    const cleanTitle = sanitizeTitle(video.title || prev.title || '');
    const seriesName = video._isAnime ? (video.series || getSeriesName(cleanTitle)) : getSeriesName(cleanTitle);

    const record = {
        key,
        link: video.link || prev.link || '',
        hash: hashUrl,
        title: cleanTitle,
        series: seriesName,
        seriesSlug: video.seriesSlug || prev.seriesSlug || '',
        epNum: video.epNum || getEpisodeNumber(cleanTitle) || 0,
        thumbnail: video.thumbnail || prev.thumbnail || 'logo.png',
        isAnime: Boolean(video._isAnime),
        currentTime: sec,
        duration: dur,
        completed,
        exactTracking: exactTracking || Boolean(prev.exactTracking),
        updatedAt: Date.now()
    };

    playbackProgressMap[key] = record;

    const sKey = getSeriesResumeKeyFromInfo(record.isAnime, record.seriesSlug, record.series || record.title);
    if (sKey) {
        seriesResumeMap[sKey] = {
            seriesKey: sKey,
            epKey: key,
            epNum: record.epNum,
            hash: hashUrl,
            title: cleanTitle,
            updatedAt: Date.now()
        };
    }

    const now = Date.now();
    if (forceFlush || now - lastProgressWriteAt >= 2800) {
        lastProgressWriteAt = now;
        persistPlaybackProgressMap();
    }
    updateResumeStatusBarUI(record);
}

function updateResumeStatusBarUI(record) {
    const bar = document.getElementById('resume-status-bar');
    const badge = document.getElementById('resume-badge-text');
    const hint = document.getElementById('resume-hint-text');
    if (!bar || !badge || !hint) return;

    if (!record || (record.currentTime < 5 && !record.completed)) {
        bar.style.display = 'none';
        return;
    }

    bar.style.display = 'flex';
    if (record.completed) {
        badge.textContent = 'Episode Completed';
        hint.textContent = 'Finished watching - click Restart 0:00 to rewatch from start.';
    } else {
        const durPart = record.duration > 0 ? ` / ${formatTimeMMSS(record.duration)}` : '';
        badge.textContent = `Resume ${formatTimeMMSS(record.currentTime)}${durPart}`;
        hint.textContent = record.exactTracking
            ? 'Synced live with player - automatically resumes here if you leave.'
            : 'Session time saved - external hosts may require seeking to this time.';
    }
}

function renderContinueWatchingSection() {
    const section = document.getElementById('continue-watching-section');
    const carousel = document.getElementById('continue-watching-carousel');
    if (!section || !carousel) return;

    if (window.location.hash.startsWith('#watch')) {
        section.style.display = 'none';
        return;
    }

    const inProgress = Object.values(playbackProgressMap)
        .filter(item => item && !item.completed && Number(item.currentTime) >= 8 && item.hash)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, 12);

    if (inProgress.length === 0) {
        section.style.display = 'none';
        carousel.innerHTML = '';
        return;
    }

    section.style.display = 'block';
    carousel.innerHTML = '';

    inProgress.forEach(item => {
        const card = document.createElement('div');
        card.className = 'popular-card continue-card';
        const pct = item.duration > 0
            ? Math.min(98, Math.max(5, Math.round((item.currentTime / item.duration) * 100)))
            : Math.min(92, Math.max(6, Math.round((item.currentTime / 1440) * 100)));
        const epText = item.epNum ? `Ep ${item.epNum}` : 'Resume';
        const timeText = formatTimeMMSS(item.currentTime);
        const typeBadge = item.isAnime
            ? '<span class="card-badge-top-left card-badge-anime">ANIME</span>'
            : '<span class="card-badge-top-left">ONA</span>';

        card.innerHTML = `
            <div class="card-thumb-wrapper">
                <img src="${item.thumbnail || 'logo.png'}" referrerpolicy="no-referrer" onerror="handleImageError(this);" alt="${item.title}" loading="lazy">
                ${typeBadge}
                <button type="button" class="continue-remove-btn" title="Remove from Continue Watching" aria-label="Remove">&times;</button>
                <span class="card-badge-bottom-left">${epText}</span>
                <span class="card-badge-bottom-right">${timeText}</span>
                <div class="card-progress-track"><div class="card-progress-fill" style="width:${pct}%"></div></div>
            </div>
            <div class="card-details">
                <h3 class="card-title">${item.title}</h3>
            </div>
        `;

        const removeBtn = card.querySelector('.continue-remove-btn');
        if (removeBtn) {
            removeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                delete playbackProgressMap[item.key];
                persistPlaybackProgressMap();
                renderContinueWatchingSection();
            });
        }

        card.addEventListener('click', () => {
            const freshIdx = (!item.isAnime && item.link && Array.isArray(allVideos)) ? allVideos.findIndex(v => v.link === item.link) : -1; window.location.hash = freshIdx >= 0 ? `#watch?idx=${freshIdx}` : item.hash;
        });

        carousel.appendChild(card);
    });
}

function stopPlaybackTracking() {
    if (activeWatchTimerId) {
        clearInterval(activeWatchTimerId);
        activeWatchTimerId = null;
    }
    if (activeWatchState && activeWatchState.video && activeWatchState.currentTime >= 5) {
        savePlaybackProgress(activeWatchState.video, activeWatchState.currentTime, activeWatchState.duration, activeWatchState.isSdkTracked, true);
    }
    activeWatchState = null;
    if (activeDmPlayer) {
        try {
            if (typeof activeDmPlayer.destroy === 'function') activeDmPlayer.destroy();
        } catch {}
        activeDmPlayer = null;
    }
}

function startFallbackPlaybackTracker(video, initialSec) {
    if (!video) return;
    activeWatchState = {
        video,
        currentTime: initialSec || 0,
        duration: 1440,
        isSdkTracked: false
    };
    const existing = getProgressForVideo(video);
    updateResumeStatusBarUI(existing || { currentTime: initialSec || 0, duration: 0, exactTracking: false });

    activeWatchTimerId = setInterval(() => {
        if (!activeWatchState || activeWatchState.isSdkTracked) return;
        if (document.visibilityState !== 'visible' || !watchSection || watchSection.style.display === 'none') return;
        if (activeWatchState.currentTime < 1440) {
            activeWatchState.currentTime += 5;
            if (activeWatchState.currentTime >= 10) {
                savePlaybackProgress(activeWatchState.video, activeWatchState.currentTime, 0, false, false);
            }
        }
    }, 5000);
}

function appendPlayerTitleBar(videoTitle) {
    if (!videoTitle || !playerContainer) return;
    const titleClean = sanitizeTitle(videoTitle);
    const titleBar = document.createElement('div');
    titleBar.className = 'player-title-bar';
    titleBar.innerHTML = `
        <span class="player-title-logo"><span class="logo-accent">Fallen</span>Anime</span>
        <span class="player-title-divider">|</span>
        <span class="player-title-text">${titleClean}</span>
    `;
    playerContainer.appendChild(titleBar);
}

function extractEmbedSrcUrl(rawHtml, fallbackUrl) {
    if (rawHtml) {
        const m = rawHtml.match(/\bsrc\s*=\s*(["'])([^"']+)\1/i);
        if (m && m[2]) return m[2];
    }
    return fallbackUrl || '';
}

function applyResumeAndQualityToUrl(url, resumeSec) {
    if (!url || typeof url !== 'string') return url;
    try {
        if (/(?:youtube\.com\/embed|youtube-nocookie\.com\/embed)/i.test(url)) {
            const parsed = new URL(url);
            parsed.searchParams.set('enablejsapi', '1');
            parsed.searchParams.set('rel', '0');
            if (userPreferredQuality === '1080') parsed.searchParams.set('vq', 'hd1080');
            else if (userPreferredQuality === '720') parsed.searchParams.set('vq', 'hd720');
            if (resumeSec >= 8) parsed.searchParams.set('start', String(Math.floor(resumeSec)));
            return parsed.toString();
        }
        if (/vimeo\.com/i.test(url) && resumeSec >= 8) {
            return url.split('#')[0] + `#t=${Math.floor(resumeSec)}s`;
        }
    } catch {}
    return url;
}

function ensureDailymotionSdk(playerId) {
    const pid = playerId || DAILYMOTION_PLAYER_ID;
    if (window.dailymotion && typeof window.dailymotion.createPlayer === 'function') {
        return Promise.resolve(window.dailymotion);
    }
    if (dmSdkPromises[pid]) return dmSdkPromises[pid];

    dmSdkPromises[pid] = new Promise((resolve, reject) => {
        const existing = document.querySelector(`script[src*="geo.dailymotion.com/libs/player/${pid}.js"]`);
        if (existing) {
            const waitPoll = setInterval(() => {
                if (window.dailymotion && typeof window.dailymotion.createPlayer === 'function') {
                    clearInterval(waitPoll);
                    resolve(window.dailymotion);
                }
            }, 100);
            setTimeout(() => { clearInterval(waitPoll); reject(new Error('DM SDK wait timeout')); }, 5000);
            return;
        }
        let settled = false;
        const loadTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            delete dmSdkPromises[pid];
            reject(new Error('DM SDK script load timeout'));
        }, 4500);
        const script = document.createElement('script');
        script.src = `https://geo.dailymotion.com/libs/player/${pid}.js`;
        script.async = true;
        script.onload = () => {
            if (settled) return;
            settled = true;
            clearTimeout(loadTimer);
            if (window.dailymotion && typeof window.dailymotion.createPlayer === 'function') {
                resolve(window.dailymotion);
            } else {
                delete dmSdkPromises[pid];
                reject(new Error('DM SDK global missing after load'));
            }
        };
        script.onerror = () => {
            if (settled) return;
            settled = true;
            clearTimeout(loadTimer);
            delete dmSdkPromises[pid];
            reject(new Error('Failed to load Dailymotion SDK script'));
        };
        document.head.appendChild(script);
    });
    return dmSdkPromises[pid];
}

function updateActiveQualityBadge(text) {
    const b = document.getElementById('active-quality-badge');
    if (b && text) b.textContent = text;
}

function applyDailymotionQuality(player) {
    if (!player || typeof player.setQuality !== 'function') return;
    try {
        const target = parseInt(userPreferredQuality || '1080', 10);
        if (typeof player.getState === 'function') {
            player.getState().then(state => {
                const list = state && Array.isArray(state.videoQualitiesList) ? state.videoQualitiesList : [];
                if (list.length > 0) {
                    const numeric = list.map(q => parseInt(q, 10)).filter(n => !isNaN(n)).sort((a, b) => b - a);
                    const picked = numeric.find(n => n <= target) || numeric[0];
                    if (picked) {
                        const cur = parseInt(state.videoQuality || '0', 10);
                        if (cur !== picked) player.setQuality(String(picked));
                        updateActiveQualityBadge(`${picked}p HD`);
                        return;
                    }
                }
                player.setQuality(String(target));
                updateActiveQualityBadge(`Target ${target}p`);
            }).catch(() => {
                try { player.setQuality(String(target)); } catch {}
            });
        } else {
            player.setQuality(String(target));
        }
    } catch {}
}

function mountDailymotionPlayerWithSdk(safeUrl, videoId, videoTitle, activeVideo, resumeSec) {
    const playerMatch = safeUrl.match(/geo\.dailymotion\.com\/player\/([a-zA-Z0-9]+)\.html/i);
    const playerId = playerMatch ? playerMatch[1] : DAILYMOTION_PLAYER_ID;
    const renderId = `${videoId}_${Date.now()}`;
    playerContainer.dataset.dmRenderId = renderId;

    const existingRec = activeVideo ? getProgressForVideo(activeVideo) : null;
    updateResumeStatusBarUI(existingRec || (resumeSec >= 8 ? { currentTime: resumeSec, duration: 0, exactTracking: true } : null));

    const mountIframeFallback = () => {
        if (playerContainer.dataset.dmRenderId !== renderId) return;
        const startParam = resumeSec >= 8 ? `&startTime=${Math.floor(resumeSec)}` : '';
        const srcUrl = `https://geo.dailymotion.com/player/${playerId}.html?video=${videoId}${startParam}`;
        playerContainer.innerHTML = `<iframe src="${srcUrl}" referrerpolicy="origin" frameborder="0" allowfullscreen allow="autoplay; fullscreen; picture-in-picture; web-share"></iframe>`;
        const iframeEl = playerContainer.querySelector('iframe');
        if (iframeEl) {
            iframeEl.onerror = () => switchToNextWorkingMirror('Player iframe error');
        }
        appendPlayerTitleBar(videoTitle);
        if (activeVideo) startFallbackPlaybackTracker(activeVideo, resumeSec);
    };

    playerContainer.innerHTML = `<div id="dm-sdk-target" class="dm-sdk-host"></div>`;
    appendPlayerTitleBar(videoTitle);

    let dmMounted = false;
    const dmWatchdog = setTimeout(() => {
        if (!dmMounted && playerContainer.dataset.dmRenderId === renderId) {
            console.warn('[DM SDK timeout fallback to iframe]');
            mountIframeFallback();
        }
    }, 3500);

    ensureDailymotionSdk(playerId).then(dm => {
        if (playerContainer.dataset.dmRenderId !== renderId || dmMounted) return;
        const targetEl = document.getElementById('dm-sdk-target');
        if (!targetEl) return;

        const dmParams = {};
        if (resumeSec >= 8) dmParams.startTime = Math.floor(resumeSec);

        return dm.createPlayer('dm-sdk-target', {
            player: playerId,
            video: videoId,
            params: dmParams
        }).then(player => {
            if (playerContainer.dataset.dmRenderId !== renderId || dmMounted) {
                try { player.destroy(); } catch {}
                return;
            }
            dmMounted = true;
            clearTimeout(dmWatchdog);
            activeDmPlayer = player;
            let didAutoSeek = false;
            let knownDuration = 0;

            activeWatchState = {
                video: activeVideo,
                currentTime: resumeSec || 0,
                duration: 0,
                isSdkTracked: true
            };

            const onQualities = () => applyDailymotionQuality(player);
            const evs = dm.events || {};
            updateActiveQualityBadge(`Target ${userPreferredQuality}p`);
            player.on(evs.VIDEO_QUALITIESREADY || 'qualitiesavailable', onQualities);
            player.on(evs.VIDEO_PLAYING || 'playing', onQualities);
            player.on(evs.PLAY || 'play', onQualities);
            player.on(evs.VIDEO_QUALITYCHANGE || 'qualitychange', (st) => {
                const cur = parseInt(st?.videoQuality || '0', 10);
                const list = Array.isArray(st?.videoQualitiesList) ? st.videoQualitiesList : [];
                const target = parseInt(userPreferredQuality || '1080', 10);
                if (cur > 0) updateActiveQualityBadge(`${cur}p HD`);
                if (list.length > 0 && cur > 0) {
                    const numeric = list.map(q => parseInt(q, 10)).filter(n => !isNaN(n)).sort((a, b) => b - a);
                    const best = numeric.find(n => n <= target) || numeric[0];
                    if (best && cur < best) player.setQuality(String(best));
                }
            });
            player.on(evs.VIDEO_START || 'start', () => {
                applyDailymotionQuality(player);
                if (resumeSec >= 8 && !didAutoSeek && typeof player.seek === 'function') {
                    didAutoSeek = true;
                    try { player.seek(Math.floor(resumeSec)); } catch {}
                }
            });
            player.on(evs.AD_END || 'ad_end', () => applyDailymotionQuality(player));
            player.on(evs.VIDEO_DURATIONCHANGE || 'durationchange', (st) => {
                const d = Number(st?.videoDuration || 0);
                if (d > 0) {
                    knownDuration = d;
                    if (activeWatchState) activeWatchState.duration = d;
                }
            });
            player.on(evs.VIDEO_TIMECHANGE || 'timeupdate', (st) => {
                const t = Number(st?.videoTime ?? st?.time ?? 0);
                const d = Number(st?.videoDuration || knownDuration || 0);
                if (d > 0) knownDuration = d;
                if (activeWatchState) {
                    activeWatchState.currentTime = t;
                    activeWatchState.duration = knownDuration;
                }
                if (activeVideo && t >= 5) {
                    savePlaybackProgress(activeVideo, t, knownDuration, true, false);
                }
            });
            const onDmFatal = (ev) => {
                if (playerContainer.dataset.dmRenderId !== renderId) return;
                console.warn('[DM Player error, switching mirror]', ev);
                switchToNextWorkingMirror('Dailymotion playback unavailable');
            };
            player.on(evs.PLAYER_ERROR || 'error', onDmFatal);
            player.on(evs.VIDEO_ERROR || 'videoerror', onDmFatal);
        });
    }).catch(err => {
        clearTimeout(dmWatchdog);
        if (dmMounted) return;
        console.warn('[DM SDK fallback to iframe]', err);
        mountIframeFallback();
    });
}

function initEnhancerAndResumeControls() {
    const qualitySelect = document.getElementById('stream-quality-select');
    if (qualitySelect) {
        qualitySelect.value = userPreferredQuality;
        qualitySelect.addEventListener('change', () => {
            userPreferredQuality = qualitySelect.value || '1080';
            safeLocalStorage.setItem(QUALITY_PREF_KEY, userPreferredQuality);
            if (activeDmPlayer) {
                applyDailymotionQuality(activeDmPlayer);
            } else if (currentDetailedVideo && Array.isArray(currentDetailedVideo.mirrors) && currentDetailedVideo.mirrors.length > 1) {
                currentDetailedVideo.mirrors = reorderMirrors(currentDetailedVideo.mirrors);
                const m = currentDetailedVideo.mirrors[0];
                if (mirrorSelect && m) {
                    mirrorSelect.innerHTML = '';
                    currentDetailedVideo.mirrors.forEach(item => {
                        const o = document.createElement('option');
                        o.value = item.index;
                        o.textContent = item.label;
                        mirrorSelect.appendChild(o);
                    });
                    mirrorSelect.value = m.index;
                    loadMirrorPlayer(m, currentDetailedVideo.title);
                }
            }
        });
    }

const theaterBtn = document.getElementById('btn-theater-mode');
    const watchContainer = document.querySelector('.watch-container');
    if (theaterBtn && watchContainer) {
        theaterBtn.addEventListener('click', () => {
            const on = watchContainer.classList.toggle('theater-mode');
            theaterBtn.classList.toggle('active', on);
        });
    }

    const adjustResume = (deltaSec) => {
        if (!currentDetailedVideo) return;
        const cur = (activeWatchState ? activeWatchState.currentTime : 0) || getSavedResumeSeconds(currentDetailedVideo);
        const nextSec = Math.max(0, Math.floor(cur + deltaSec));
        if (activeWatchState) activeWatchState.currentTime = nextSec;
        savePlaybackProgress(currentDetailedVideo, nextSec, activeWatchState?.duration || 0, activeWatchState?.isSdkTracked || false, true);
        if (activeDmPlayer && typeof activeDmPlayer.seek === 'function') {
            try { activeDmPlayer.seek(nextSec); } catch {}
        }
    };

    const minusBtn = document.getElementById('btn-resume-minus');
    const plusBtn = document.getElementById('btn-resume-plus');
    const restartBtn = document.getElementById('btn-resume-restart');
    const completeBtn = document.getElementById('btn-resume-complete');
    const clearContinueBtn = document.getElementById('btn-clear-continue');

    if (minusBtn) minusBtn.addEventListener('click', () => adjustResume(-30));
    if (plusBtn) plusBtn.addEventListener('click', () => adjustResume(30));

    if (restartBtn) {
        restartBtn.addEventListener('click', () => {
            if (!currentDetailedVideo) return;
            if (activeWatchState) activeWatchState.currentTime = 0;
            savePlaybackProgress(currentDetailedVideo, 0, activeWatchState?.duration || 0, activeWatchState?.isSdkTracked || false, true);
            if (activeDmPlayer && typeof activeDmPlayer.seek === 'function') {
                try { activeDmPlayer.seek(0); } catch {}
            } else if (currentDetailedVideo.mirrors && mirrorSelect) {
                const m = currentDetailedVideo.mirrors.find(x => x.index == mirrorSelect.value) || currentDetailedVideo.mirrors[0];
                if (m) loadMirrorPlayer(m, currentDetailedVideo.title);
            }
        });
    }

    if (completeBtn) {
        completeBtn.addEventListener('click', () => {
            if (!currentDetailedVideo) return;
            const k = getEpisodeProgressKey(currentDetailedVideo);
            const dur = activeWatchState?.duration || 1440;
            savePlaybackProgress(currentDetailedVideo, dur, dur, true, true);
            if (playbackProgressMap[k]) {
                playbackProgressMap[k].completed = true;
                persistPlaybackProgressMap();
                updateResumeStatusBarUI(playbackProgressMap[k]);
            }
            if (currentDetailedVideo.link) markEpisodeWatched(currentDetailedVideo.link);
        });
    }

    if (clearContinueBtn) {
        clearContinueBtn.addEventListener('click', () => {
            playbackProgressMap = {};
            seriesResumeMap = {};
            persistPlaybackProgressMap();
            renderContinueWatchingSection();
        });
    }

    if (!isMessageListenerAttached) {
        isMessageListenerAttached = true;
        window.addEventListener('message', (event) => {
            if (!activeWatchState || !activeWatchState.video) return;
            let data = event.data;
            if (typeof data === 'string') {
                try { data = JSON.parse(data); } catch { return; }
            }
            if (!data || typeof data !== 'object') return;
            if (data.event === 'infoDelivery' && data.info && typeof data.info.currentTime === 'number') {
                activeWatchState.isSdkTracked = true;
                activeWatchState.currentTime = data.info.currentTime;
                if (typeof data.info.duration === 'number') activeWatchState.duration = data.info.duration;
                if (data.info.currentTime >= 5) {
                    savePlaybackProgress(activeWatchState.video, data.info.currentTime, activeWatchState.duration, true, false);
                }
            } else if (typeof data.currentTime === 'number' && data.currentTime >= 5) {
                activeWatchState.isSdkTracked = true;
                activeWatchState.currentTime = data.currentTime;
                if (typeof data.duration === 'number') activeWatchState.duration = data.duration;
                savePlaybackProgress(activeWatchState.video, data.currentTime, activeWatchState.duration, true, false);
            }
        });

        window.addEventListener('pagehide', () => {
            if (activeWatchState && activeWatchState.video && activeWatchState.currentTime >= 5) {
                savePlaybackProgress(activeWatchState.video, activeWatchState.currentTime, activeWatchState.duration, activeWatchState.isSdkTracked, true);
            }
        });
    }
}