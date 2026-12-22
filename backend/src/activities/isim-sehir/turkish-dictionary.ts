export type IsimSehirCategory = 'isim' | 'sehir_ulke' | 'hayvan' | 'bitki' | 'esya' | 'unlu';

export const ISIM_SEHIR_CATEGORIES: Array<{ key: IsimSehirCategory; label: string }> = [
    { key: 'isim', label: 'İsim' },
    { key: 'sehir_ulke', label: 'Ülke / Şehir' },
    { key: 'hayvan', label: 'Hayvan' },
    { key: 'bitki', label: 'Bitki' },
    { key: 'esya', label: 'Eşya' },
    { key: 'unlu', label: 'Ünlü' },
];

export const PLAYABLE_LETTERS = [
    'A', 'B', 'C', 'Ç', 'D', 'E', 'F', 'G', 'H', 'İ',
    'K', 'L', 'M', 'N', 'O', 'Ö', 'P', 'R', 'S', 'Ş',
    'T', 'U', 'Ü', 'V', 'Y', 'Z',
];

const TR_CHAR_MAP: Record<string, string> = {
    i: 'İ',
    ı: 'I',
    ş: 'Ş',
    ğ: 'Ğ',
    ü: 'Ü',
    ö: 'Ö',
    ç: 'Ç',
    â: 'A',
    î: 'İ',
    û: 'U',
    Â: 'A',
    Î: 'İ',
    Û: 'U',
};

/**
 * Alpine Linux / locale bağımsız deterministik Türkçe büyük harfe çevirme.
 */
export function trUpper(raw: string): string {
    let out = '';
    for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        out += TR_CHAR_MAP[ch] ?? ch.toUpperCase();
    }
    return out;
}

export function trNormalizeWord(raw: string): string {
    if (!raw) return '';
    const cleaned = raw
        .replace(/[^\p{L}\s-]/gu, '')
        .replace(/[-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return trUpper(cleaned);
}

const RAW_ISIM = [
    'Ahmet', 'Ali', 'Ayşe', 'Arda', 'Aslı', 'Aylin', 'Alper', 'Atakan', 'Aysu', 'Azra', 'Aydın', 'Adem', 'Asya', 'Alp', 'Aras', 'Ateş',
    'Burak', 'Berk', 'Beyza', 'Buse', 'Büşra', 'Barış', 'Berkay', 'Berat', 'Bora', 'Batuhan', 'Berna', 'Betül', 'Beren', 'Bilal', 'Bahar',
    'Can', 'Cem', 'Ceren', 'Cansu', 'Cemre', 'Cihan', 'Cenk', 'Ceyda', 'Ceylan', 'Cüneyt', 'Cemal', 'Cahit', 'Celal',
    'Çağrı', 'Çağla', 'Çağlar', 'Çağatay', 'Çınar', 'Çiçek', 'Çiğdem', 'Çetin',
    'Deniz', 'Defne', 'Derya', 'Damla', 'Dilara', 'Doğa', 'Doğan', 'Doruk', 'Duran', 'Dursun', 'Duygu', 'Demir', 'Davut', 'Dicle',
    'Ege', 'Ece', 'Elif', 'Emre', 'Enes', 'Eren', 'Esra', 'Eylül', 'Eray', 'Ercan', 'Erdem', 'Erkan', 'Esin', 'Ezgi', 'Ela', 'Emir', 'Efe', 'Engin',
    'Fatih', 'Fatma', 'Furkan', 'Fırat', 'Ferhat', 'Feride', 'Feyza', 'Fikret', 'Funda', 'Filiz', 'Fuat', 'Faruk', 'Fehmi',
    'Gizem', 'Gökhan', 'Gökçe', 'Gamze', 'Gül', 'Gülay', 'Gülşen', 'Güneş', 'Güven', 'Galip', 'Görkem', 'Gözde', 'Gonca',
    'Hakan', 'Halil', 'Hasan', 'Hatice', 'Hande', 'Hazal', 'Hüseyin', 'Hülya', 'Haluk', 'Hamza', 'Hayri', 'Hilal', 'Harun', 'Hicran',
    'İbrahim', 'İlayda', 'İrem', 'İlker', 'İsmail', 'İpek', 'İrfan', 'İhsan', 'İzzet', 'İnci', 'İdil', 'İlkay', 'İlhan',
    'Kaan', 'Kadir', 'Kerem', 'Kemal', 'Koray', 'Kıvanç', 'Kader', 'Kübra', 'Kardelen', 'Kamil', 'Kazım', 'Kenan', 'Kaya', 'Kuzey',
    'Leyla', 'Lale', 'Levent', 'Lina', 'Latif', 'Lütfi', 'Lokman', 'Leman',
    'Mehmet', 'Murat', 'Mustafa', 'Merve', 'Melisa', 'Melis', 'Mert', 'Mete', 'Mine', 'Melek', 'Mesut', 'Metin', 'Miraç', 'Miray', 'Muhammed', 'Musa',
    'Nehir', 'Nisa', 'Naz', 'Nazlı', 'Nihan', 'Nisan', 'Nur', 'Nuran', 'Nuri', 'Necati', 'Nedim', 'Nihat', 'Nil', 'Nilüfer', 'Nadir',
    'Oğuz', 'Oğuzhan', 'Onur', 'Okan', 'Orhan', 'Osman', 'Oya', 'Ozan', 'Oktay', 'Olcay', 'Orkun', 'Oğulcan',
    'Ömer', 'Özge', 'Özlem', 'Özgür', 'Önder', 'Özkan', 'Öykü', 'Özen', 'Ömür', 'Özhan',
    'Pelin', 'Pınar', 'Polat', 'Perihan', 'Poyraz', 'Pamir', 'Peri', 'Peker',
    'Rana', 'Recep', 'Rıza', 'Rüzgar', 'Rümeysa', 'Ramazan', 'Raşit', 'Reyhan', 'Rıdvan', 'Ruhi', 'Rojda', 'Rabia',
    'Selin', 'Sema', 'Sena', 'Serkan', 'Serhat', 'Sevgi', 'Sinem', 'Sinan', 'Su', 'Sude', 'Süleyman', 'Salih', 'Sami', 'Samet', 'Seda', 'Selçuk', 'Semih', 'Sezer', 'Sıla',
    'Şahin', 'Şebnem', 'Şenol', 'Şeref', 'Şeyma', 'Şirin', 'Şükrü', 'Şafak', 'Şevval', 'Şule', 'Şamil',
    'Taha', 'Tahir', 'Talha', 'Taner', 'Tarık', 'Tarkan', 'Tayfun', 'Tolga', 'Tuğba', 'Tuğçe', 'Tuna', 'Tuncay', 'Turan', 'Turgut', 'Tülay', 'Tekin',
    'Ufuk', 'Uğur', 'Umut', 'Utku', 'Uygar', 'Ulaş', 'Ulvi', 'Uras',
    'Ümit', 'Ülkü', 'Ünal', 'Ünsal', 'Üstün', 'Üzeyir',
    'Volkan', 'Veli', 'Vedat', 'Vildan', 'Vural', 'Vahap', 'Veysel', 'Vefa',
    'Yusuf', 'Yasin', 'Yağmur', 'Yasemin', 'Yavuz', 'Yeliz', 'Yiğit', 'Yunus', 'Yılmaz', 'Yelda', 'Yekta', 'Yeşim', 'Yaren',
    'Zeynep', 'Zehra', 'Zafer', 'Zeki', 'Zeliha', 'Ziya', 'Zübeyde', 'Zülfü', 'Zerrin', 'Zümra',
];

const RAW_SEHIR = [
    // 81 Türkiye ili
    'Adana', 'Adıyaman', 'Afyonkarahisar', 'Afyon', 'Ağrı', 'Aksaray', 'Amasya', 'Ankara', 'Antalya', 'Ardahan', 'Artvin', 'Aydın',
    'Balıkesir', 'Bartın', 'Batman', 'Bayburt', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa',
    'Çanakkale', 'Çankırı', 'Çorum',
    'Denizli', 'Diyarbakır', 'Düzce',
    'Edirne', 'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir',
    'Gaziantep', 'Giresun', 'Gümüşhane',
    'Hakkari', 'Hatay',
    'Iğdır', 'Isparta', 'İstanbul', 'İzmir',
    'Kahramanmaraş', 'Karabük', 'Karaman', 'Kars', 'Kastamonu', 'Kayseri', 'Kırıkkale', 'Kırklareli', 'Kırşehir', 'Kilis', 'Kocaeli', 'Konya', 'Kütahya',
    'Malatya', 'Manisa', 'Mardin', 'Mersin', 'Muğla', 'Muş',
    'Nevşehir', 'Niğde',
    'Ordu', 'Osmaniye',
    'Rize',
    'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas',
    'Şanlıurfa', 'Urfa', 'Şırnak',
    'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli',
    'Uşak',
    'Van',
    'Yalova', 'Yozgat',
    'Zonguldak',
    // Önemli ilçeler & dünya şehirleri (eksik harfleri zenginleştirmek için)
    'Alanya', 'Amsterdam', 'Atina', 'Bakü', 'Barselona', 'Berlin', 'Beyrut', 'Bodrum', 'Brüksel', 'Budapeşte', 'Bükreş',
    'Cenevre', 'Cezayir', 'Cizre', 'Cide', 'Chicago', 'Cebelitarık', 'Ceyhan', 'Cemil', 'Çeşme', 'Çorlu', 'Çubuk', 'Çerkezköy', 'Çivril',
    'Dubai', 'Dublin', 'Doha', 'Dortmund', 'Datça', 'Dalaman',
    'Edremit', 'Erciş', 'Ereğli', 'Fethiye', 'Floransa', 'Frankfurt', 'Fatsa', 'Finike',
    'Gazipaşa', 'Gelibolu', 'Gebze', 'Göreme', 'Halep', 'Hamburg', 'Helsinki', 'Hong Kong', 'Hopa', 'Haymana',
    'İskenderun', 'İnegöl', 'İznik', 'İzmit', 'İslamabad', 'Kabil', 'Kahire', 'Kiev', 'Kopenhag', 'Kuşadası', 'Kemer', 'Körfez',
    'Londra', 'Lizbon', 'Lyon', 'Los Angeles', 'Lefkoşa', 'Lüleburgaz', 'Lüksemburg',
    'Madrid', 'Marsilya', 'Mekke', 'Medine', 'Milano', 'Miami', 'Moskova', 'Münih', 'Marmaris', 'Manavgat',
    'Nairobi', 'Napoli', 'New York', 'Nicosia', 'Nazilli', 'Niksar', 'Nallıhan',
    'Oslo', 'Ottawa', 'Oxford', 'Of', 'Orhangazi', 'Oltu', 'Odemiş', 'Ödemiş', 'Özgür', 'Özbek', 'Ören', 'Özalp', 'Ölüdeniz', 'Ördekli',
    'Paris', 'Pekin', 'Prag', 'Porto', 'Polatlı', 'Pendik', 'Palu', 'Pozantı',
    'Roma', 'Rotterdam', 'Riyad', 'Reyhanlı', 'Refahiye', 'Rodos',
    'Selanik', 'Seul', 'Sofya', 'Stockholm', 'Strazburg', 'Sidney', 'Söke', 'Safranbolu', 'Silifke', 'Sivrihisar',
    'Şam', 'Şanghay', 'Şile', 'Şişli', 'Şereflikoçhisar', 'Şarköy',
    'Tahran', 'Tiflis', 'Tokyo', 'Toronto', 'Tunus', 'Tarsus', 'Torbalı', 'Turgutlu',
    'Üsküp', 'Ürgüp', 'Ünye', 'Üsküdar', 'Ümraniye', 'Üzümlü', 'Uçhisar', 'Ula', 'Urla', 'Ulaanbaatar',
    'Varşova', 'Venedik', 'Viyana', 'Valensiya', 'Viranşehir', 'Vezirköprü',
    'Yakutsk', 'Yeni Delhi', 'Yerevan', 'Yokohama', 'Yalıkavak', 'Yatağan',
    'Zürih', 'Zagreb', 'Zanzibar', 'Zara', 'Zile', 'Zeytinburnu',
];

const RAW_HAYVAN = [
    'Aslan', 'At', 'Ayı', 'Akrep', 'Ahtapot', 'Albatros', 'Antilop', 'Ağaçkakan', 'Anakonda', 'Akbaba', 'Arı',
    'Balık', 'Balina', 'Baykuş', 'Bizon', 'Böcek', 'Bukalemun', 'Boğa', 'Bozayı', 'Bülbül', 'Bıldırcın',
    'Ceylan', 'Cırcır böceği', 'Civciv', 'Cüce şempanze', 'Canavar balığı', 'Camgöz',
    'Çakal', 'Çita', 'Çekirge', 'Çipura', 'Çoban köpeği', 'Çalıkuşu', 'Çaylak',
    'Deve', 'Devekuşu', 'Domuz', 'Doğan', 'Delfin', 'Dinozor', 'Dülger', 'Denizatı', 'Denizanası',
    'Eşek', 'Ejderha', 'Eşek arısı', 'Engerek', 'Emu', 'Elma kurdu',
    'Fil', 'Fare', 'Fok', 'Flamingo', 'Fırtınakuşu', 'Fırkateyn kuşu', 'Farel',
    'Geyik', 'Gergedan', 'Goril', 'Güvercin', 'Guguk kuşu', 'Gelincik', 'Geko', 'Gözlüklü yılan',
    'Horoz', 'Hamster', 'Hamsi', 'Hipopotam', 'Hoopoe', 'Hindi', 'Hayalet balık', 'Hörgüçlü deve',
    'İnek', 'İguana', 'İstiridye', 'İspinoz', 'İbibik', 'İpek böceği', 'İmpala',
    'Kedi', 'Köpek', 'Kuş', 'Kaplan', 'Kurt', 'Koyun', 'Keçi', 'Kartal', 'Karga', 'Kelebek', 'Karınca', 'Kaplumbağa', 'Kertenkele', 'Kanguru', 'Kirpi', 'Koala', 'Kuğu', 'Kunduz', 'Köstebek', 'Kılıç balığı', 'Kurbağa', 'Kobra', 'Kumru',
    'Leylek', 'Leopar', 'Lama', 'Lemur', 'Lüfer', 'Levrek', 'Langust',
    'Maymun', 'Manda', 'Martı', 'Mors', 'Mirket', 'Marmot', 'Mezgit', 'Midye', 'Morina', 'Muhabbet kuşu',
    'Nandu', 'Narval', 'Nautilus', 'Nergis balığı', 'Nehir yunus',
    'Ork', 'Orka', 'Orangutan', 'Ornitorenk', 'Ocelot', 'Oğlak', 'Okapi', 'Opossum',
    'Ördek', 'Örümcek', 'Öküz', 'Ötleğen',
    'Panda', 'Panter', 'Papağan', 'Penguen', 'Puma', 'Porsuk', 'Pire', 'Palamut', 'Pelikan', 'Piton', 'Pirana',
    'Rakun', 'Ren geyiği', 'Rina', 'Ringa', 'Rüzgar kuşu',
    'Sincap', 'Sırtlan', 'Sığırcık', 'Salyangoz', 'Sazan', 'Sinek', 'Sivrisinek', 'Somon', 'Su aygırı', 'Samur', 'Serçe', 'Solucan', 'Sansar',
    'Şahin', 'Şempanze', 'Şebek', 'Şişeburun yunus', 'Şeytan vatozu',
    'Tavşan', 'Tavuk', 'Tilki', 'Timsah', 'Tavus kuşu', 'Tazmanya canavarı', 'Tukan', 'Turna', 'Tırtıl', 'Tarantula', 'Ton balığı', 'Tekir',
    'Uğur böceği', 'Uskumru', 'Uçan balık', 'Uçan sincap', 'Ulu doğan',
    'Üveyik', 'Üçgen yengeç',
    'Vaşak', 'Vatoz', 'Vampir yarasa', 'Varan', 'Vombat',
    'Yılan', 'Yunus', 'Yarasa', 'Yengeç', 'Yusufçuk', 'Yaban domuzu', 'Yılan balığı', 'Yavru kedi', 'Yak',
    'Zürafa', 'Zebra', 'Zargana', 'Zoka balığı', 'Zehirli kurbağa',
];

const RAW_BITKI = [
    'Armut', 'Ayva', 'Avokado', 'Ananas', 'Ahududu', 'Adaçayı', 'Akasya', 'Asma', 'Antep fıstığı', 'Ayrık otu', 'Alıç', 'Açelya',
    'Biber', 'Brokoli', 'Böğürtlen', 'Badem', 'Bezelye', 'Bamya', 'Buğday', 'Bambu', 'Begonya', 'Biberiye', 'Bakla', 'Balkabağı',
    'Ceviz', 'Civanperçemi', 'Centiyane', 'Cüce palmiye', 'Cennet hurması',
    'Çilek', 'Çay', 'Çam', 'Çınar', 'Çiğdem', 'Çemen', 'Çörek otu', 'Çarkıfelek', 'Çoban çantası', 'Çavdar',
    'Domates', 'Dut', 'Defne', 'Dereotu', 'Devedikeni', 'Düğün çiçeği', 'Dolmalık biber', 'Dar', 'Darı',
    'Elma', 'Erik', 'Enginar', 'Erguvan', 'Ekinezya', 'Ebegümeci', 'Ejder meyvesi', 'Eğrelti otu',
    'Fındık', 'Fıstık', 'Fasulye', 'Fesleğen', 'Frenk üzümü', 'Fulya', 'Frenk soğanı', 'Ficus', 'Funda',
    'Gül', 'Gelincik', 'Greyfurt', 'Gürgen', 'Göknar', 'Günebakan', 'Geven', 'Glayöl',
    'Havuç', 'Hurma', 'Hindistan cevizi', 'Hıyar', 'Haşhaş', 'Ihlamur', 'Hanımeli', 'Hünnap', 'Hardal', 'Hercai menekşe',
    'İncir', 'İğde', 'İsot', 'İtburnu', 'İnka eriği', 'İris', 'İsveç şalgamı',
    'Kiraz', 'Kayısı', 'Karpuz', 'Kavun', 'Kivi', 'Kabak', 'Kestane', 'Karnabahar', 'Kereviz', 'Kekik', 'Karanfil', 'Kaktüs', 'Kasımpatı', 'Kavak', 'Kayın', 'Kızılcık', 'Kimyon', 'Kuşburnu', 'Keten', 'Kişniş', 'Kardelen',
    'Limon', 'Lavanta', 'Lale', 'Lahana', 'Lotus', 'Liçi', 'Ladin', 'Leylak',
    'Muz', 'Mandalin', 'Mandalina', 'Mısır', 'Marul', 'Maydanoz', 'Mantar', 'Menekşe', 'Manolya', 'Meşe', 'Mimoza', 'Mürver', 'Muşmula', 'Melisa', 'Mercimek', 'Mersin',
    'Nar', 'Nane', 'Nergis', 'Nohut', 'Nilüfer', 'Nektarin',
    'Orkide', 'Okaliptüs', 'Oğulotu', 'Orman gülü', 'Otsu bitki', 'Ota',
    'Ökse otu', 'Ökaliptüs', 'Öd ağacı',
    'Portakal', 'Patates', 'Patlıcan', 'Pırasa', 'Papatya', 'Pancar', 'Palmiye', 'Pazı', 'Pelin otu', 'Peygamber çiçeği', 'Pirinç', 'Pekan cevizi',
    'Reyhan', 'Roka', 'Rezene', 'Ravend', 'Rhododendron', 'Rızık otu',
    'Salatalık', 'Soğan', 'Sarımsak', 'Sümbül', 'Söğüt', 'Susam', 'Sardunya', 'Sarmaşık', 'Sırık fasulye', 'Siyah çay', 'Semizotu', 'Sedir', 'Soya',
    'Şeftali', 'Şalgam', 'Şakayık', 'Şimşir', 'Şerbetçiotu', 'Şam fıstığı',
    'Turp', 'Tere', 'Turunç', 'Trabzon hurması', 'Tütün', 'Tarçın', 'Tarhun', 'Tespih ağacı',
    'Uskun', 'Udi hindi', 'Unutma beni', 'Uyku çiçeği',
    'Üzüm', 'Üvez', 'Üçgül', 'Üzerlik',
    'Vişne', 'Vanilya', 'Veba otu', 'Vetch',
    'Yonca', 'Yasemin', 'Yaban mersini', 'Yulaf', 'Yılbaşı çiçeği', 'Yer elması', 'Yer fıstığı', 'Yıldız çiçeği', 'Yeşil biber', 'Yenidünya',
    'Zeytin', 'Zencefil', 'Zambak', 'Zerdali', 'Zerdeçal', 'Zakkum', 'Zencefil kökü',
];

const RAW_ESYA = [
    'Ayna', 'Abajur', 'Askı', 'Anahtar', 'Avize', 'Atkı', 'Araba', 'Asansör', 'Ayakkabı', 'Ateşlük', 'Ataş',
    'Bardak', 'Bıçak', 'Bilgisayar', 'Buzdolabı', 'Bavul', 'Bant', 'Battaniye', 'Boya', 'Biberon', 'Bisiklet', 'Bileklik', 'Bulaşık makinesi',
    'Cüzdan', 'Cetvel', 'Ceket', 'Cam', 'Cımbız', 'Cezve', 'Cebelik', 'Cep telefonu', 'Cihaz',
    'Çanta', 'Çatal', 'Çekiç', 'Çerçeve', 'Çaydanlık', 'Çarşaf', 'Çamaşır makinesi', 'Çorap', 'Çakmak', 'Çöp kutusu', 'Çalar saat',
    'Defter', 'Dolap', 'Düdük', 'Düğme', 'Dürbün', 'Daktilo', 'Dantel', 'Dondurucu', 'Davalık', 'Dambıl', 'Diş fırçası',
    'Elbise', 'Eldiven', 'El feneri', 'Eşarp', 'Ekran', 'Etek', 'Emzik', 'Elektrik süpürgesi', 'Eşik', 'El arabası',
    'Fırça', 'Fincan', 'Fener', 'Fırın', 'Fermuar', 'Fare', 'Filitre', 'Fön makinesi', 'Flüt', 'Fotoğraf makinesi', 'Folyo',
    'Gözlük', 'Gitar', 'Gömlek', 'Gardırop', 'Geri dönüşüm kutusu', 'Gümüşlük', 'Güneş gözlüğü', 'Gazete', 'Güveç',
    'Halı', 'Havlu', 'Hırka', 'Hoparlör', 'Harita', 'Havan', 'Hamak', 'Huni', 'Hokka', 'Hesap makinesi',
    'İğne', 'İplik', 'İbrik', 'İskemle', 'İnternet modemi', 'İstasyon', 'İlaç kutusu',
    'Kalem', 'Kağıt', 'Kapı', 'Koltuk', 'Kupa', 'Kaşık', 'Kavanoz', 'Klima', 'Klavye', 'Kulaklık', 'Kilit', 'Kutu', 'Kova', 'Kemer', 'Küpe', 'Kitap', 'Kazak', 'Komodin', 'Kürdan', 'Kase',
    'Lamba', 'Leğen', 'Laptop', 'Lastik', 'Lokal', 'Lustrin', 'Lök', 'Lif',
    'Masa', 'Makas', 'Monitör', 'Mikrofon', 'Minder', 'Mikrodalga', 'Mum', 'Matkap', 'Merdiven', 'Mutfak robotu', 'Mendil', 'Mühür', 'Mızrap',
    'Notebook', 'Nevresim', 'Nargile', 'Nişan yüzüğü', 'Narenciye sıkacağı',
    'Oklava', 'Oyuncak', 'Oto koltuğu', 'Ocak', 'Oda kokusu', 'Org', 'Oya',
    'Önlük', 'Örtü', 'Ölçü kabı', 'Örgü şişi', 'Örs',
    'Pantolon', 'Perde', 'Pencere', 'Priz', 'Pil', 'Paspas', 'Plak', 'Piyano', 'Pipo', 'Pense', 'Pijama', 'Poset', 'Poşet',
    'Radyo', 'Raf', 'Rende', 'Robot', 'Ruj', 'Resim', 'Raket', 'Raptiye', 'Rulo',
    'Sandalye', 'Saat', 'Sepet', 'Silgi', 'Sehpa', 'Sobası', 'Soba', 'Süpürge', 'Sürahi', 'Saksı', 'Sabun', 'Sırt çantası', 'Süzgeç', 'Saç kurutma makinesi',
    'Şemsiye', 'Şapka', 'Şişe', 'Şamdan', 'Şarj aleti', 'Şort', 'Şömine', 'Şifonyer', 'Şekerlik', 'Şerit metre',
    'Tabak', 'Telefon', 'Televizyon', 'Tencere', 'Tava', 'Tarak', 'Terlik', 'Tepsi', 'Termos', 'Tuş', 'Tüp', 'Tornavida', 'Tost makinesi', 'Top',
    'Uçak', 'Uzatma kablosu', 'Ustura', 'Uyku tulumu', 'USB bellek',
    'Ütü', 'Üçgen cetvel', 'Üniforma', 'Üstüpü',
    'Vazo', 'Valiz', 'Vida', 'Vantilatör', 'Vişne suyu bardağı', 'Vites', 'Vok', 'Viyola',
    'Yastık', 'Yorgan', 'Yüzük', 'Yatak', 'Yelpaze', 'Yağdanlık', 'Yemek masası', 'Yay', 'Yumurtalık',
    'Zarf', 'Zil', 'Zincir', 'Zımpara', 'Zımba', 'Zıbın', 'Zeytinlik',
];

const RAW_ULKE = [
    'Almanya', 'Amerika', 'Amerika Birleşik Devletleri', 'ABD', 'Andorra', 'Angola', 'Antigua', 'Arjantin', 'Arnavutluk', 'Avustralya', 'Avusturya', 'Azerbaycan', 'Afganistan',
    'Bahamalar', 'Bahreyn', 'Bangladeş', 'Barbados', 'Belarus', 'Belçika', 'Belize', 'Benin', 'Bhutan', 'Birleşik Arap Emirlikleri', 'BAE', 'Birleşik Krallık', 'Bolivya', 'Bosna Hersek', 'Botsvana', 'Brezilya', 'Brunei', 'Bulgaristan', 'Burkina Faso', 'Burundi',
    'Cezayir', 'Cibuti', 'Çad', 'Çekya', 'Çek Cumhuriyeti', 'Çin',
    'Danimarka', 'Dominik Cumhuriyeti', 'Dominika', 'Doğu Timor',
    'Ekvador', 'Ekvator Ginesi', 'El Salvador', 'Endonezya', 'Eritre', 'Ermenistan', 'Estonya', 'Esvatini', 'Etiyopya',
    'Fas', 'Fiji', 'Fildişi Sahili', 'Filipinler', 'Filistin', 'Finlandiya', 'Fransa',
    'Gabon', 'Gambiya', 'Gana', 'Gine', 'Gine Bissau', 'Grenada', 'Guatemala', 'Guyana', 'Güney Afrika', 'Güney Kore', 'Güney Sudan', 'Gürcistan',
    'Haiti', 'Hırvatistan', 'Hindistan', 'Hollanda', 'Honduras',
    'Irak', 'İngiltere', 'İran', 'İrlanda', 'İspanya', 'İsrail', 'İsveç', 'İsviçre', 'İtalya', 'İzlanda',
    'Jamaika', 'Japonya',
    'Kamboçya', 'Kamerun', 'Kanada', 'Karadağ', 'Katar', 'Kazakistan', 'Kenya', 'Kıbrıs', 'Kırgızistan', 'Kiribati', 'Kolombiya', 'Komorlar', 'Kongo', 'Kosova', 'Kosta Rika', 'Kuveyt', 'Kuzey Kore', 'Kuzey Makedonya', 'Küba', 'KKTC',
    'Laos', 'Lesotho', 'Letonya', 'Liberya', 'Libya', 'Liechtenstein', 'Litvanya', 'Lübnan', 'Lüksemburg',
    'Macaristan', 'Madagaskar', 'Makedonya', 'Malavi', 'Maldivler', 'Malezya', 'Mali', 'Malta', 'Marshall Adaları', 'Mauritius', 'Meksika', 'Mısır', 'Mikronezya', 'Moğolistan', 'Moldova', 'Monako', 'Moritanya', 'Mozambik', 'Myanmar',
    'Namibya', 'Nauru', 'Nepal', 'Nijer', 'Nijerya', 'Nikaragua', 'Norveç',
    'Orta Afrika Cumhuriyeti', 'Özbekistan', 'Oman', 'Umman',
    'Pakistan', 'Palau', 'Panama', 'Papua Yeni Gine', 'Paraguay', 'Peru', 'Polonya', 'Portekiz',
    'Romanya', 'Ruanda', 'Rusya',
    'Saint Kitts', 'Saint Lucia', 'Saint Vincent', 'Samoa', 'San Marino', 'Sao Tome', 'Senegal', 'Seyşeller', 'Sırbistan', 'Sierra Leone', 'Singapur', 'Slovakya', 'Slovenya', 'Solomon Adaları', 'Somali', 'Sri Lanka', 'Sudan', 'Surinam', 'Suriye', 'Suudi Arabistan',
    'Şili',
    'Tacikistan', 'Tanzanya', 'Tayland', 'Tayvan', 'Togo', 'Tonga', 'Trinidad ve Tobago', 'Tunus', 'Tuvalu', 'Türkiye', 'Türkmenistan',
    'Uganda', 'Ukrayna', 'Umman', 'Uruguay', 'Ürdün',
    'Vanuatu', 'Vatikan', 'Venezuela', 'Vietnam',
    'Yemen', 'Yeni Zelanda', 'Yunanistan',
    'Zambiya', 'Zimbabve',
];

const RAW_UNLU = [
    // A
    'Atatürk', 'Mustafa Kemal Atatürk', 'Ajda Pekkan', 'Aleyna Tilki', 'Arda Güler', 'Arda Turan', 'Aras Bulut İynemli', 'Acun Ilıcalı', 'Ahmet Kaya', 'Ahmet Kural', 'Aslı Enver', 'Ata Demirer', 'Alina Boz', 'Aşkın Nur Yengi', 'Ayten Alpman', 'Adele', 'Al Pacino', 'Angelina Jolie', 'Ariana Grande', 'Albert Einstein', 'Aşık Veysel', 'Aysel Gürel', 'Ali Sunal',
    // B
    'Barış Manço', 'Beren Saat', 'Burak Özçivit', 'Buray', 'Bülent Ersoy', 'Beyazıt Öztürk', 'Birce Akalay', 'Bergüzar Korel', 'Barış Arduç', 'Brad Pitt', 'Beyonce', 'Billie Eilish', 'Bill Gates', 'Bennu Yıldırımlar', 'Büşra Pekin', 'Berdan Mardini',
    // C
    'Cem Yılmaz', 'Cem Karaca', 'Candan Erçetin', 'Cansu Dere', 'Can Yaman', 'Cem Adrian', 'Cüneyt Arkın', 'Caner Erkin', 'Ceza', 'Cristiano Ronaldo', 'Ceylan Ertem', 'Can Bonomo', 'Cem Özer', 'Cengiz Kurtoğlu',
    // Ç
    'Çağatay Ulusoy', 'Çelik', 'Çetin Tekindor', 'Çağan Irmak', 'Çolpan İlhan', 'Çiğdem Talu', 'Çağla Şıkel', 'Çınar',
    // D
    'Demet Akalın', 'Demet Evgar', 'Demet Özdemir', 'Duman', 'Deniz Seki', 'Doğa Rutkay', 'Dua Lipa', 'Drake', 'Denzel Washington', 'Devrim Özkan', 'Derya Uluğ', 'Defne Samyeli',
    // E
    'Ebru Gündeş', 'Ezhel', 'Edis', 'Ece Seçkin', 'Edip Akbayram', 'Emel Sayın', 'Engin Akyürek', 'Engin Altan Düzyatan', 'Erkan Petekkaya', 'Erol Evgin', 'Elçin Sangu', 'Ezgi Mola', 'Eminem', 'Ed Sheeran', 'Elon Musk', 'Erkin Koray', 'Erman Toroğlu', 'Ersin Korkut', 'Eşkıya', 'Erşan Kuneri',
    // F
    'Fatih Terim', 'Ferdi Tayfur', 'Funda Arar', 'Feridun Düzağaç', 'Fahriye Evcen', 'Fikret Kızılok', 'Fatma Girik', 'Feyyaz Yiğit', 'Filiz Akın', 'Fırat Tanış', 'Ferzan Özpetek', 'Freddie Mercury',
    // G
    'Gülşen', 'Gupse Özay', 'Gökhan Türkmen', 'Gökhan Özoğuz', 'Gülben Ergen', 'Gülse Birsel', 'Gökçe Bahadır', 'Gazapizm', 'Gönül Yazar', 'Galatasaray', 'Göksel', 'Genco Erkal',
    // H
    'Hadise', 'Haluk Bilginer', 'Haluk Levent', 'Hande Yener', 'Hande Erçel', 'Hakan Çalhanoğlu', 'Hayko Cepkin', 'Hülya Avşar', 'Hülya Koçyiğit', 'Hakan Peker', 'Hüsnü Şenlendirici', 'Hazal Kaya', 'Hakkı Bulut', 'Hakan Taşıyan', 'Hasan Can Kaya', 'Harun Kolçak', 'Harry Styles',
    // İ
    'İbrahim Tatlıses', 'İrem Derici', 'İsmail YK', 'İlber Ortaylı', 'İlyas Yalçıntaş', 'İbrahim Büyükak', 'İzel', 'İskender Paydaş', 'İbrahim Kutluay', 'İcardi', 'Mauro Icardi', 'İbrahim Çelikkol', 'İlhan Şeşen', 'İsmet İnönü',
    // K
    'Kemal Sunal', 'Kıvanç Tatlıtuğ', 'Kenan İmirzalıoğlu', 'Kenan Doğulu', 'Kerem Bürsin', 'Kerem Aktürkoğlu', 'Koray Avcı', 'Kayahan', 'Kaan Tangöze', 'Kaan Urgancıoğlu', 'Kibariye', 'Kanye West', 'Keanu Reeves', 'Kobe Bryant', 'Katy Perry',
    // L
    'Levent Kırca', 'Lionel Messi', 'Lady Gaga', 'Leonardo DiCaprio', 'LeBron James', 'Leman Sam', 'Lvbel C5', 'Luka Modric',
    // M
    'Müslüm Gürses', 'Mabel Matiz', 'Meryem Uzerli', 'Murat Boz', 'Mustafa Sandal', 'Mustafa Ceceli', 'Mirkelam', 'Mor ve Ötesi', 'Manga', 'Motive', 'Mert Yazıcıoğlu', 'Mert Ramazan Demir', 'Mete Gazoz', 'Michael Jackson', 'Metin Akpınar', 'Mahsun Kırmızıgül', 'Melek Mosso', 'Melike Şahin', 'Merve Boluğur', 'Mesut Özil', 'Mazhar Alanson', 'Mithat Can', 'Münir Özkul',
    // N
    'Neşet Ertaş', 'Nazan Öncel', 'Nilüfer', 'Nil Karaibrahimgil', 'Nurgül Yeşilçay', 'Nuri Bilge Ceylan', 'Neco', 'Neslihan Atagül', 'Nejat İşler', 'Norm Ender', 'Nazım Hikmet', 'Nükhet Duru', 'Neymar', 'Nicola Tesla', 'Nikola Tesla',
    // O
    'Orhan Gencebay', 'Oğuzhan Koç', 'Okan Bayülgen', 'Onur Akın', 'Olgun Şimşek', 'Oktay Kaynarca', 'Ozan Doğulu', 'Orhan Pamuk', 'Osman Sonant', 'Ozan Güven', 'Oğuz Atay',
    // Ö
    'Özcan Deniz', 'Özgün', 'Öykü Gürman', 'Öykü Karayel', 'Özge Özpirinçci', 'Özlem Tekin', 'Önder Şahin', 'Özdemir Asaf', 'Özgü Namal',
    // P
    'Pelin Karahan', 'Pinhani', 'Pınar Deniz', 'Polat Alemdar', 'Perihan Savaş', 'Peker Açıkalın', 'Pele',
    // R
    'Rihanna', 'Rafet El Roman', 'Recep Tayyip Erdoğan', 'Robert De Niro', 'Rober Hatemo', 'Rasim Öztekin', 'Reynmen', 'Rıza Kocaoğlu', 'Reha Muhtar', 'Rüştiye', 'Rüştü Reçber',
    // S
    'Sezen Aksu', 'Sertab Erener', 'Sagopa Kajmer', 'Sıla', 'Simge', 'Serdar Ortaç', 'Serenay Sarıkaya', 'Selda Bağcan', 'Semicenk', 'Sefo', 'Sibel Can', 'Serhat Teoman', 'Sinan Akçıl', 'Sunay Akın', 'Serkan Keskin', 'Selçuk Yöntem', 'Shakira', 'Selena Gomez', 'Sergen Yalçın',
    // Ş
    'Şener Şen', 'Şebnem Ferah', 'Şahan Gökbakar', 'Şevval Sam', 'Şevket Çoruh', 'Şehinşah', 'Şenol Güneş', 'Şükrü Özyıldız', 'Şenay Gürler', 'Şoray Uzun',
    // T
    'Tarkan', 'Teoman', 'Türkan Şoray', 'Tarık Akan', 'Tolga Çevik', 'Tuğba Yurt', 'Tuba Büyüküstün', 'Tan Taşçı', 'Taylor Swift', 'Tom Cruise', 'Tom Hanks', 'Tanju Çolak', 'Tamer Karadağlı', 'Tolgahan Sayışman', 'Tuncel Kurtiz', 'Timuçin Esen',
    // U
    'Uğur Yücel', 'Uzi', 'Umut Kuzey', 'Uraz Kaygılaroğlu', 'Ufuk Beydemir', 'Ufuk Özkan', 'Uğur Dündar', 'Uğurhan', 'Usain Bolt',
    // Ü
    'Ümit Besen', 'Ümit Yaşar Oğuzcan', 'Ünal Aysal', 'Ümit Sayın', 'Ümit Davala',
    // V
    'Volkan Konak', 'Volkan Demirel', 'Vahide Perçin', 'Vedat Milor', 'Vega', 'Victor Osimhen', 'Vincent Aboubakar',
    // Y
    'Yıldız Tilbe', 'Yalın', 'Yılmaz Erdoğan', 'Yılmaz Güney', 'Yüksek Sadakat', 'Yaşar', 'Yıldız Kenter', 'Yonca Evcimik', 'Yavuz Bingöl', 'Yusuf Dikeç', 'Yusuf Yazıcı', 'Yiğit Özşener',
    // Z
    'Zeki Müren', 'Zeynep Bastık', 'Zülfü Livaneli', 'Zerrin Özer', 'Zafer Algöz', 'Ziya Gökalp', 'Zinedine Zidane', 'Zlatan Ibrahimovic', 'Ziynet Sali',
];

function buildSet(words: string[]): Set<string> {
    const s = new Set<string>();
    for (const w of words) {
        const norm = trNormalizeWord(w);
        if (norm) s.add(norm);
    }
    return s;
}

export const TURKISH_DICTIONARY: Record<IsimSehirCategory, Set<string>> = {
    isim: buildSet(RAW_ISIM),
    sehir_ulke: buildSet([...RAW_SEHIR, ...RAW_ULKE]),
    hayvan: buildSet(RAW_HAYVAN),
    bitki: buildSet(RAW_BITKI),
    esya: buildSet(RAW_ESYA),
    unlu: buildSet(RAW_UNLU),
};

export type ValidationStatus = 'empty' | 'auto_accept' | 'auto_reject' | 'pending_vote';

export interface EntryValidationResult {
    normalized: string;
    status: ValidationStatus;
    reason?: string;
}

export function validateCategoryEntry(
    category: IsimSehirCategory,
    targetLetter: string,
    rawInput: string,
): EntryValidationResult {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) {
        return { normalized: '', status: 'empty' };
    }
    if (/\d/.test(trimmed)) {
        return { normalized: trNormalizeWord(trimmed), status: 'auto_reject', reason: 'Sayı içeremez' };
    }
    const normalized = trNormalizeWord(trimmed);
    if (normalized.length < 2) {
        return { normalized, status: 'auto_reject', reason: 'Çok kısa' };
    }
    const letterNorm = trUpper(targetLetter.trim())[0];
    if (normalized[0] !== letterNorm) {
        return {
            normalized,
            status: 'auto_reject',
            reason: `"${letterNorm}" harfi ile başlamıyor`,
        };
    }
    if (TURKISH_DICTIONARY[category].has(normalized)) {
        return { normalized, status: 'auto_accept', reason: 'Sözlük onaylı' };
    }
    return { normalized, status: 'pending_vote', reason: 'Oylama bekleniyor' };
}
