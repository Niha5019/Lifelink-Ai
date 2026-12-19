const Facility = require('../models/Facility');
const Inventory = require('../models/Inventory');
const Request = require('../models/Request');
const User = require('../models/User');

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidCoordPair(lat, lon) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    (lat !== 0 || lon !== 0)
  );
}

function classifyFacilityType(name = '', category = '', type = '', extraTags = {}) {
  const haystack = [
    name,
    category,
    type,
    extraTags?.healthcare,
    extraTags?.amenity,
    extraTags?.['healthcare:speciality'],
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (
    haystack.includes('donation centre') ||
    haystack.includes('donation center') ||
    haystack.includes('blood donation') ||
    haystack.includes('donor centre') ||
    haystack.includes('donor center') ||
    haystack.includes('blood camp')
  ) {
    return 'DonationCentre';
  }
  if (
    haystack.includes('blood_bank') ||
    haystack.includes('blood bank') ||
    haystack.includes('blood centre') ||
    haystack.includes('blood center') ||
    haystack.includes('transfusion')
  ) {
    return 'BloodBank';
  }
  return 'Hospital';
}

function formatOsmAddress(item) {
  const a = item.address || {};
  const street = [a.house_number, a.road || a.pedestrian || a.footway]
    .map((p) => (p ? String(p).trim() : ''))
    .filter(Boolean)
    .join(' ');
  const area = [a.neighbourhood, a.suburb, a.residential, a.quarter]
    .map((p) => (p ? String(p).trim() : ''))
    .find(Boolean) || '';
  const city = [a.city, a.town, a.village, a.city_district, a.state_district, a.county]
    .map((p) => (p ? String(p).trim() : ''))
    .find(Boolean) || '';
  const state = a.state ? String(a.state).trim() : '';
  const pin = a.postcode ? String(a.postcode).trim() : '';

  const unique = [...new Set([street, area, city, state, pin].filter(Boolean))];
  if (unique.length > 0) return unique.join(', ');
  if (item.display_name) {
    return String(item.display_name)
      .split(',')
      .slice(1, 6)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
  }
  return '';
}

async function reverseGeocodeArea(lat, lon) {
  if (!isValidCoordPair(lat, lon)) return '';
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
    let res = await fetch(url, {
      headers: { 'User-Agent': 'LifeLinkAI/1.0 (https://lifelink-ai.local)', Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 429 || res.status === 503) {
      await new Promise((resolve) => setTimeout(resolve, 1150));
      res = await fetch(url, {
        headers: { 'User-Agent': 'LifeLinkAI/1.0 (https://lifelink-ai.local)', Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
    }
    if (res.ok) {
      const data = await res.json();
      const formatted = formatOsmAddress(data) || String(data?.display_name || '').trim();
      if (formatted) return formatted;
    }
  } catch (_) {}

  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=en`;
    const bdcRes = await fetch(bdcUrl, { signal: AbortSignal.timeout(5000) });
    if (bdcRes.ok) {
      const bdc = await bdcRes.json();
      const parts = [
        bdc?.locality,
        bdc?.city !== bdc?.locality ? bdc?.city : '',
        bdc?.principalSubdivision,
        bdc?.postcode,
      ]
        .map((p) => (p ? String(p).trim() : ''))
        .filter(Boolean);
      const unique = [...new Set(parts)];
      if (unique.length > 0) return unique.join(', ');
    }
  } catch (_) {}

  return '';
}

function firstNonEmpty(...values) {
  for (const val of values) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim().split(';')[0].trim();
    }
  }
  return '';
}

function buildOverpassOsmItem(el) {
  const tags = el.tags || {};
  return {
    name: tags.name || tags['name:en'] || '',
    display_name: tags['addr:full'] || '',
    address: {
      house_number: tags['addr:housenumber'],
      road: tags['addr:street'] || tags['addr:road'],
      neighbourhood: tags['addr:neighbourhood'],
      suburb: tags['addr:suburb'],
      city: tags['addr:city'],
      town: tags['addr:town'],
      village: tags['addr:village'],
      county: tags['addr:district'],
      state: tags['addr:state'],
      postcode: tags['addr:postcode'],
    },
  };
}

async function fetchOverpassFacilities(lat, lon, radiusKm) {
  const radiusMeters = Math.min(35000, Math.max(500, Math.round(radiusKm * 1000)));
  const overpassQuery = `
[out:json][timeout:12];
(
  nwr(around:${radiusMeters},${lat},${lon})["amenity"="hospital"];
  nwr(around:${radiusMeters},${lat},${lon})["healthcare"~"^(hospital|blood_bank|blood_donation)$"];
  nwr(around:${radiusMeters},${lat},${lon})["blood_bank"="yes"];
);
out center tags 80;
  `.trim();

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  let lastErr = null;
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'LifeLinkAI/1.0 (https://lifelink-ai.local)',
          Accept: 'application/json',
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: AbortSignal.timeout(6500),
      });

      if (response.status === 429) {
        const rateErr = new Error('OpenStreetMap Overpass API rate limit reached.');
        rateErr.code = 'RATE_LIMITED';
        lastErr = rateErr;
        continue;
      }
      if (!response.ok) {
        lastErr = new Error(`Overpass returned HTTP ${response.status}`);
        continue;
      }

      const data = await response.json();
      const elements = Array.isArray(data?.elements) ? data.elements : [];
      const parsed = [];
      for (const el of elements) {
        const tags = el.tags || {};
        const name = firstNonEmpty(tags.name, tags['name:en']);
        if (!name) continue;
        const fLat = Number(el.lat ?? el.center?.lat);
        const fLon = Number(el.lon ?? el.center?.lon);
        if (!isValidCoordPair(fLat, fLon)) continue;

        const dist = haversineKm(lat, lon, fLat, fLon);
        if (dist > radiusKm) continue;

        const facilityType = classifyFacilityType(name, tags.amenity || '', tags.healthcare || '', tags);
        const formattedAddr = formatOsmAddress(buildOverpassOsmItem(el));
        parsed.push({
          placeKey: `osm:${el.type}:${el.id}`,
          name,
          facilityType,
          address: formattedAddr,
          phone: firstNonEmpty(
            tags.phone,
            tags['contact:phone'],
            tags['contact:mobile'],
            tags['phone:mobile'],
            tags['emergency:phone']
          ),
          openingHours: firstNonEmpty(tags.opening_hours),
          website: firstNonEmpty(tags.website, tags['contact:website']),
          email: firstNonEmpty(tags.email, tags['contact:email']),
          source: 'openstreetmap',
          bookingIntegrated: false,
          lat: fLat,
          lon: fLon,
          coordinates: [fLon, fLat],
          distance: parseFloat(dist.toFixed(1)),
        });
      }
      return parsed;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr) throw lastErr;
  return [];
}

async function fetchNominatimTerm(term, lat, lon, radiusKm, limit = 25) {
  const degLat = Math.max(0.05, Math.min(1.5, radiusKm / 111.32));
  const degLon = Math.max(
    0.05,
    Math.min(1.5, radiusKm / (111.32 * Math.max(0.2, Math.cos(toRad(lat)))))
  );
  const viewbox = `${lon - degLon},${lat + degLat},${lon + degLon},${lat - degLat}`;
  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&extratags=1&addressdetails=1` +
    `&limit=${limit}&q=${encodeURIComponent(term)}&viewbox=${encodeURIComponent(viewbox)}&bounded=1`;

  let response = await fetch(url, {
    headers: {
      'User-Agent': 'LifeLinkAI/1.0 (https://lifelink-ai.local)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (response.status === 429 || response.status === 503) {
    await new Promise((resolve) => setTimeout(resolve, 1100));
    response = await fetch(url, {
      headers: {
        'User-Agent': 'LifeLinkAI/1.0 (https://lifelink-ai.local)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
  }

  if (!response.ok) {
    const err = new Error(`OpenStreetMap Nominatim returned HTTP ${response.status}`);
    if (response.status === 429) err.code = 'RATE_LIMITED';
    throw err;
  }

  const items = await response.json();
  if (!Array.isArray(items)) return [];

  const parsed = [];
  for (const item of items) {
    const fLat = Number(item.lat);
    const fLon = Number(item.lon);
    if (!isValidCoordPair(fLat, fLon)) continue;

    const tags = item.extratags || {};
    const rawName =
      firstNonEmpty(item.name) ||
      String(item.display_name || '').split(',')[0].trim();
    if (!rawName) continue;

    const facilityType = classifyFacilityType(rawName, item.category, item.type, tags);
    const osmIdPart = item.osm_type && item.osm_id ? `${item.osm_type}:${item.osm_id}` : `place:${item.place_id}`;
    const dist = haversineKm(lat, lon, fLat, fLon);
    if (dist > radiusKm) continue;

    parsed.push({
      placeKey: `osm:${osmIdPart}`,
      name: rawName,
      facilityType,
      address: formatOsmAddress(item) || String(item.display_name || '').trim(),
      phone: firstNonEmpty(tags.phone, tags['contact:phone'], tags['contact:mobile'], tags.emergency_phone),
      openingHours: firstNonEmpty(tags.opening_hours),
      website: firstNonEmpty(tags.website, tags['contact:website']),
      email: firstNonEmpty(tags.email, tags['contact:email']),
      source: 'openstreetmap',
      lat: fLat,
      lon: fLon,
      coordinates: [fLon, fLat],
      distance: parseFloat(dist.toFixed(1)),
    });
  }
  return parsed;
}

async function fetchGooglePlaceDetailsV1(placeId, apiKey) {
  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'id,formattedAddress,nationalPhoneNumber,internationalPhoneNumber,regularOpeningHours,websiteUri',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function fetchGoogleLegacyPlaceDetails(placeId, apiKey) {
  try {
    const url =
      `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(placeId)}` +
      '&fields=formatted_phone_number,international_phone_number,opening_hours,formatted_address,website' +
      `&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const json = await res.json();
    return json.status === 'OK' ? json.result : null;
  } catch (_) {
    return null;
  }
}

async function fetchGooglePlacesIfConfigured(lat, lon, radiusKm, searchQuery) {
  const apiKey = (process.env.GOOGLE_PLACES_API_KEY || '').trim();
  if (!apiKey) return [];

  const radiusMeters = Math.min(50000, Math.max(1000, Math.round(radiusKm * 1000)));
  const fieldMask =
    'places.id,places.displayName,places.formattedAddress,places.location,places.types,' +
    'places.nationalPhoneNumber,places.internationalPhoneNumber,places.regularOpeningHours,places.websiteUri';

  // Prefer Google Places API (New) with Phone & Opening Hours FieldMask
  try {
    const v1Requests = [];
    if (searchQuery && searchQuery.trim().length >= 2) {
      v1Requests.push({
        url: 'https://places.googleapis.com/v1/places:searchText',
        body: {
          textQuery: `${searchQuery.trim()} hospital OR blood bank`,
          maxResultCount: 20,
          locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: radiusMeters } },
        },
      });
    } else {
      v1Requests.push(
        {
          url: 'https://places.googleapis.com/v1/places:searchNearby',
          body: {
            includedTypes: ['hospital'],
            maxResultCount: 20,
            locationRestriction: { circle: { center: { latitude: lat, longitude: lon }, radius: radiusMeters } },
          },
        },
        {
          url: 'https://places.googleapis.com/v1/places:searchText',
          body: {
            textQuery: 'blood bank donation centre',
            maxResultCount: 15,
            locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: radiusMeters } },
          },
        }
      );
    }

    const v1Batches = await Promise.all(
      v1Requests.map(async (r) => {
        const res = await fetch(r.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': fieldMask,
          },
          body: JSON.stringify(r.body),
          signal: AbortSignal.timeout(7000),
        });
        if (res.status === 429) {
          const e = new Error('Google Places API rate limit reached.');
          e.code = 'RATE_LIMITED';
          throw e;
        }
        if (!res.ok) throw new Error(`Google Places v1 HTTP ${res.status}`);
        const json = await res.json();
        return Array.isArray(json.places) ? json.places : [];
      })
    );

    const parsedV1 = [];
    for (const list of v1Batches) {
      for (const p of list) {
        const fLat = Number(p.location?.latitude);
        const fLon = Number(p.location?.longitude);
        const name = p.displayName?.text;
        if (!isValidCoordPair(fLat, fLon) || !name) continue;
        const dist = haversineKm(lat, lon, fLat, fLon);
        if (dist > radiusKm) continue;

        let phone = firstNonEmpty(p.nationalPhoneNumber, p.internationalPhoneNumber);
        let address = p.formattedAddress || '';
        let website = p.websiteUri || '';
        let hours = Array.isArray(p.regularOpeningHours?.weekdayDescriptions)
          ? p.regularOpeningHours.weekdayDescriptions[0] || ''
          : p.regularOpeningHours?.openNow === true
            ? 'Open now'
            : '';

        if (!phone && p.id && parsedV1.length < 15) {
          const det = await fetchGooglePlaceDetailsV1(p.id, apiKey);
          if (det) {
            phone = firstNonEmpty(det.nationalPhoneNumber, det.internationalPhoneNumber);
            if (!address && det.formattedAddress) address = det.formattedAddress;
            if (!website && det.websiteUri) website = det.websiteUri;
          }
        }

        parsedV1.push({
          placeKey: `gplaces:${p.id}`,
          name,
          facilityType: classifyFacilityType(name, (p.types || []).join(' '), '', {}),
          address,
          phone,
          openingHours: hours,
          website,
          email: '',
          source: 'google_places',
          bookingIntegrated: false,
          lat: fLat,
          lon: fLon,
          coordinates: [fLon, fLat],
          distance: parseFloat(dist.toFixed(1)),
        });
      }
    }
    if (parsedV1.length > 0) return parsedV1;
  } catch (v1Err) {
    if (v1Err?.code === 'RATE_LIMITED') throw v1Err;
  }

  // Legacy Google Places Nearby Search + Place Details fallback
  const queries = [];
  if (searchQuery && searchQuery.trim().length >= 2) {
    queries.push(
      `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lon}&radius=${radiusMeters}&keyword=${encodeURIComponent(searchQuery.trim())}&type=hospital&key=${encodeURIComponent(apiKey)}`
    );
  } else {
    queries.push(
      `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lon}&radius=${radiusMeters}&type=hospital&key=${encodeURIComponent(apiKey)}`,
      `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lon}&radius=${radiusMeters}&keyword=${encodeURIComponent('blood bank')}&key=${encodeURIComponent(apiKey)}`
    );
  }

  const results = await Promise.all(
    queries.map(async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (!res.ok) throw new Error(`Google Places HTTP ${res.status}`);
      const json = await res.json();
      if (json.status === 'OVER_QUERY_LIMIT') {
        const e = new Error('Google Places API rate limit reached.');
        e.code = 'RATE_LIMITED';
        throw e;
      }
      if (json.status && json.status !== 'OK' && json.status !== 'ZERO_RESULTS') {
        throw new Error(`Google Places status ${json.status}`);
      }
      return Array.isArray(json.results) ? json.results : [];
    })
  );

  const parsed = [];
  for (const list of results) {
    for (const p of list) {
      const fLat = Number(p.geometry?.location?.lat);
      const fLon = Number(p.geometry?.location?.lng);
      if (!isValidCoordPair(fLat, fLon) || !p.name) continue;
      const dist = haversineKm(lat, lon, fLat, fLon);
      if (dist > radiusKm) continue;

      let phone = '';
      let address = p.vicinity || p.formatted_address || '';
      let website = '';
      let openingHours = p.opening_hours?.open_now === true ? 'Open now' : '';

      if (p.place_id && parsed.length < 15) {
        const det = await fetchGoogleLegacyPlaceDetails(p.place_id, apiKey);
        if (det) {
          phone = firstNonEmpty(det.formatted_phone_number, det.international_phone_number);
          if (det.formatted_address) address = det.formatted_address;
          if (det.website) website = det.website;
          if (Array.isArray(det.opening_hours?.weekday_text) && det.opening_hours.weekday_text.length > 0) {
            openingHours = det.opening_hours.weekday_text[0];
          }
        }
      }

      parsed.push({
        placeKey: `gplaces:${p.place_id}`,
        name: p.name,
        facilityType: classifyFacilityType(p.name, (p.types || []).join(' '), '', {}),
        address,
        phone,
        openingHours,
        website,
        email: '',
        source: 'google_places',
        bookingIntegrated: false,
        lat: fLat,
        lon: fLon,
        coordinates: [fLon, fLat],
        distance: parseFloat(dist.toFixed(1)),
      });
    }
  }
  return parsed;
}

function deduplicateFacilities(list) {
  const byKey = new Map();
  const byGeoName = new Map();

  for (const item of list) {
    if (!item || !item.name) continue;
    const normGeoName = `${item.name.toLowerCase().replace(/[^a-z0-9]/g, '')}:${item.lat.toFixed(3)}:${item.lon.toFixed(3)}`;
    if (byKey.has(item.placeKey) || byGeoName.has(normGeoName)) {
      const existing = byKey.get(item.placeKey) || byGeoName.get(normGeoName);
      // Merge richer contact metadata without overwriting verified coordinates
      if (!existing.phone && item.phone) existing.phone = item.phone;
      if ((!existing.address || item.address.length > existing.address.length) && item.address) {
        existing.address = item.address;
      }
      if (!existing.openingHours && item.openingHours) existing.openingHours = item.openingHours;
      if (!existing.website && item.website) existing.website = item.website;
      if (item.bookingIntegrated) existing.bookingIntegrated = true;
      if (item.facilityType === 'BloodBank') existing.facilityType = 'BloodBank';
      else if (item.facilityType === 'DonationCentre' && existing.facilityType === 'Hospital') {
        existing.facilityType = 'DonationCentre';
      }
      continue;
    }
    byKey.set(item.placeKey, item);
    byGeoName.set(normGeoName, item);
  }
  return Array.from(byKey.values());
}

async function cacheFacilitiesInMongo(facilities) {
  if (!facilities.length) return;
  const now = new Date();
  const ops = facilities.map((f) => ({
    updateOne: {
      filter: { placeKey: f.placeKey },
      update: {
        $set: {
          name: f.name,
          facilityType: f.facilityType,
          address: f.address || '',
          phone: f.phone || '',
          openingHours: f.openingHours || '',
          website: f.website || '',
          email: f.email || '',
          source: f.source || 'openstreetmap',
          location: { type: 'Point', coordinates: [f.lon, f.lat] },
          cachedAt: now,
        },
      },
      upsert: true,
    },
  }));
  await Facility.bulkWrite(ops, { ordered: false }).catch((err) => {
    console.warn('Facility cache write warning:', err.message);
  });
}

async function loadCachedFacilities(lat, lon, radiusKm) {
  await Facility.init();
  const docs = await Facility.find({
    location: {
      $nearSphere: {
        $geometry: { type: 'Point', coordinates: [lon, lat] },
        $maxDistance: Math.round(radiusKm * 1000),
      },
    },
  })
    .limit(60)
    .lean();

  return docs.map((d) => {
    const cLon = Number(d.location?.coordinates?.[0]);
    const cLat = Number(d.location?.coordinates?.[1]);
    const dist = haversineKm(lat, lon, cLat, cLon);
    return {
      id: d._id.toString(),
      placeKey: d.placeKey,
      name: d.name,
      type: d.facilityType,
      facilityType: d.facilityType,
      address: d.address || '',
      phone: d.phone || '',
      openingHours: d.openingHours || '',
      website: d.website || '',
      email: d.email || '',
      source: d.source || 'openstreetmap',
      bookingIntegrated: false,
      cachedAt: d.cachedAt || d.updatedAt || null,
      lat: cLat,
      lon: cLon,
      coordinates: [cLon, cLat],
      distance: parseFloat(dist.toFixed(1)),
    };
  });
}

async function loadVerifiedMongoInventoryCenters(lat, lon, radiusKm) {
  const inventories = await Inventory.find()
    .populate('hospital', 'name role address phone location')
    .lean();

  const bloodKeys = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  const centers = [];

  for (const inv of inventories) {
    const hosp = inv.hospital;
    if (!hosp || !['Hospital', 'BloodBank'].includes(hosp.role)) continue;
    const cLon = Number(hosp.location?.coordinates?.[0]);
    const cLat = Number(hosp.location?.coordinates?.[1]);
    if (!isValidCoordPair(cLat, cLon)) continue;

    const dist = haversineKm(lat, lon, cLat, cLon);
    if (dist > radiusKm) continue;

    const stock = {};
    for (const bg of bloodKeys) {
      stock[bg] = Number.isFinite(Number(inv[bg])) ? Math.max(0, Number(inv[bg])) : 0;
    }

    const invUpdated = inv.lastUpdated || inv.updatedAt || null;
    const ageMs = invUpdated ? Date.now() - new Date(invUpdated).getTime() : Infinity;
    const isFresh = Number.isFinite(ageMs) && ageMs <= 24 * 60 * 60 * 1000;

    centers.push({
      placeKey: `mongo:${hosp._id.toString()}`,
      id: hosp._id.toString(),
      name: hosp.name,
      type: hosp.role,
      facilityType: hosp.role,
      address: hosp.address || '',
      phone: hosp.phone || '',
      openingHours: '',
      source: 'mongodb_inventory',
      bookingIntegrated: true,
      lat: cLat,
      lon: cLon,
      coordinates: [cLon, cLat],
      distance: parseFloat(dist.toFixed(1)),
      inventoryVerified: isFresh,
      inventoryStale: !isFresh,
      stock: isFresh ? stock : {},
      inventoryLastUpdated: invUpdated,
    });
  }

  return centers;
}

/**
 * Find real nearby hospitals & blood banks centered on actual GPS coordinates.
 */
async function findNearbyFacilities({
  lat,
  lon,
  radiusKm = 30,
  searchQuery = '',
  facilityType = 'All',
  bloodGroup = 'All',
  forceRefresh = false,
}) {
  const clampedRadius = Math.min(100, Math.max(1, Number(radiusKm) || 30));
  const cleanSearch = typeof searchQuery === 'string' ? searchQuery.trim() : '';

  let externalResults = [];
  let upstreamError = null;
  let fromCache = false;
  let lastUpdatedAt = null;
  let provider = 'openstreetmap';

  // Use recent cache (<12h) when not forcing refresh and not running a custom text search
  if (!forceRefresh && !cleanSearch) {
    const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);
    const cachedRecent = await loadCachedFacilities(lat, lon, clampedRadius);
    const freshEnough = cachedRecent.filter(Boolean);
    if (freshEnough.length >= 6) {
      const sampleDoc = await Facility.findOne({ placeKey: freshEnough[0].placeKey }).select('cachedAt').lean();
      if (sampleDoc && sampleDoc.cachedAt >= twelveHoursAgo) {
        externalResults = freshEnough;
        fromCache = true;
        lastUpdatedAt = sampleDoc.cachedAt;
      }
    }
  }

  if (!fromCache) {
    try {
      if (process.env.GOOGLE_PLACES_API_KEY) {
        const gPlaces = await fetchGooglePlacesIfConfigured(lat, lon, clampedRadius, cleanSearch);
        if (gPlaces.length > 0) {
          externalResults = gPlaces;
          provider = 'google_places';
        }
      }

      if (externalResults.length === 0) {
        const combined = [];
        let anySuccess = false;
        let lastErr = null;

        // 1. Overpass API returns full OSM tags (phone, contact:phone, opening_hours, addr:*) in one query
        if (!cleanSearch) {
          try {
            const overpassList = await fetchOverpassFacilities(lat, lon, clampedRadius);
            if (overpassList.length > 0) {
              anySuccess = true;
              combined.push(...overpassList);
            }
          } catch (ovErr) {
            lastErr = ovErr;
          }
        }

        // 2. Nominatim enriches addresses & fills results when Overpass returned fewer than 5 centers or during search
        if (cleanSearch || combined.length < 5) {
          const terms = cleanSearch
            ? [`${cleanSearch} hospital`, `${cleanSearch} blood bank`, `${cleanSearch} blood donation`]
            : ['blood bank', 'hospital'];

          for (let idx = 0; idx < terms.length; idx += 1) {
            if (idx > 0) {
              await new Promise((resolve) => setTimeout(resolve, 1050));
            }
            try {
              const batch = await fetchNominatimTerm(terms[idx], lat, lon, clampedRadius, 25);
              anySuccess = true;
              combined.push(...batch);
            } catch (err) {
              lastErr = err;
            }
          }
        }

        if (!anySuccess && lastErr) {
          throw lastErr;
        }
        externalResults = deduplicateFacilities(combined);
      }

      lastUpdatedAt = new Date();
      if (externalResults.length > 0) {
        await cacheFacilitiesInMongo(externalResults);
      }
    } catch (err) {
      upstreamError = err;
      const fallbackCache = await loadCachedFacilities(lat, lon, clampedRadius);
      if (fallbackCache.length > 0) {
        externalResults = fallbackCache;
        fromCache = true;
        lastUpdatedAt = fallbackCache[0]?.cachedAt || null;
      }
    }
  }

  // Merge verified MongoDB Inventory centers if any exist
  const verifiedCenters = await loadVerifiedMongoInventoryCenters(lat, lon, clampedRadius);
  const merged = deduplicateFacilities([...verifiedCenters, ...externalResults]).map((item) => ({
    id: item.id || item.placeKey,
    placeKey: item.placeKey,
    name: item.name,
    type: item.facilityType,
    facilityType: item.facilityType,
    address: item.address || 'Address not listed in directory',
    phone: item.phone || '',
    openingHours: item.openingHours || '',
    website: item.website || '',
    source: item.source || provider,
    bookingIntegrated: Boolean(item.bookingIntegrated),
    cachedAt: item.cachedAt || lastUpdatedAt || null,
    lat: item.lat,
    lon: item.lon,
    coordinates: [item.lon, item.lat],
    distance: item.distance,
    inventoryVerified: Boolean(item.inventoryVerified),
    inventoryStale: Boolean(item.inventoryStale),
    stock: item.inventoryVerified ? item.stock : {},
    inventoryLastUpdated: item.inventoryLastUpdated || null,
  }));

  if (upstreamError && merged.length === 0) {
    const error = new Error(upstreamError.message || 'Failed to fetch nearby hospitals and blood banks.');
    error.code = upstreamError.code === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'UPSTREAM_ERROR';
    throw error;
  }

  // Filter by search query
  let filtered = merged;
  if (cleanSearch) {
    const qLower = cleanSearch.toLowerCase();
    filtered = filtered.filter(
      (c) =>
        c.name.toLowerCase().includes(qLower) ||
        c.address.toLowerCase().includes(qLower)
    );
  }

  // Filter by facility type ('All', 'Hospital', 'BloodBank', 'DonationCentre', 'DonateCenters')
  if (facilityType && facilityType !== 'All') {
    if (facilityType === 'DonateCenters') {
      filtered = filtered.filter((c) => c.facilityType === 'BloodBank' || c.facilityType === 'DonationCentre');
    } else {
      filtered = filtered.filter((c) => c.facilityType === facilityType);
    }
  }

  // Blood group matching (never fake inventory; only filter out centers with explicitly 0 verified stock)
  const validGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  let verifiedInventoryMatches = 0;
  if (bloodGroup && validGroups.includes(bloodGroup)) {
    filtered = filtered.filter((c) => {
      if (!c.inventoryVerified) return true; // Public directory entry without reported inventory stays visible with unverified badge
      const count = Number(c.stock?.[bloodGroup] ?? 0);
      if (count > 0) {
        verifiedInventoryMatches += 1;
        return true;
      }
      return false;
    });

    // Rank centers with verified matching stock first, then nearest distance
    filtered.sort((a, b) => {
      const aMatch = a.inventoryVerified && Number(a.stock?.[bloodGroup] ?? 0) > 0 ? 1 : 0;
      const bMatch = b.inventoryVerified && Number(b.stock?.[bloodGroup] ?? 0) > 0 ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return a.distance - b.distance;
    });
  } else {
    filtered.sort((a, b) => a.distance - b.distance);
  }

  const bloodRequirements = await loadVerifiedBloodRequirements(lat, lon, clampedRadius);

  return {
    centers: filtered,
    bloodRequirements,
    provider,
    fromCache,
    lastUpdatedAt: lastUpdatedAt ? new Date(lastUpdatedAt).toISOString() : null,
    externalInventoryConnected: verifiedCenters.length > 0,
    verifiedInventoryMatches,
    totalCount: filtered.length,
    hospitalCount: filtered.filter((c) => c.facilityType === 'Hospital').length,
    bloodBankCount: filtered.filter((c) => c.facilityType === 'BloodBank').length,
    donationCentreCount: filtered.filter((c) => c.facilityType === 'DonationCentre').length,
  };
}

/**
 * Load genuine active hospital/blood-bank blood requirements ONLY from trusted hospital/blood-bank accounts.
 * Never exposes private patient records or creates synthetic requirements.
 */
async function loadVerifiedBloodRequirements(lat, lon, radiusKm) {
  const trustedSenders = await User.find({
    role: { $in: ['Hospital', 'BloodBank'] },
  })
    .select('_id name phone address')
    .lean();

  if (!trustedSenders.length) return [];

  const senderMap = new Map(trustedSenders.map((u) => [u._id.toString(), u]));
  const reqDocs = await Request.find({
    requester: { $in: trustedSenders.map((u) => u._id) },
    status: { $in: ['Pending', 'Accepted'] },
  })
    .sort({ createdAt: -1 })
    .limit(40)
    .lean();

  const list = [];
  for (const r of reqDocs) {
    const coords = r.hospitalLocation?.coordinates || r.location?.coordinates;
    const rLon = Array.isArray(coords) ? Number(coords[0]) : NaN;
    const rLat = Array.isArray(coords) ? Number(coords[1]) : NaN;
    if (!isValidCoordPair(rLat, rLon)) continue;
    const dist = haversineKm(lat, lon, rLat, rLon);
    if (dist > radiusKm) continue;

    const sender = senderMap.get(r.requester?.toString()) || {};
    list.push({
      id: r._id.toString(),
      bloodGroup: r.bloodGroup,
      unitsRequired: r.unitsRequired || 1,
      hospitalName: r.hospitalName || sender.name || 'Authorized Hospital',
      address: r.hospitalAddress || sender.address || '',
      contactPhone: r.contactPhone || sender.phone || '',
      status: r.status,
      urgency: r.urgency || 'Normal',
      createdAt: r.createdAt || null,
      lat: rLat,
      lon: rLon,
      distance: parseFloat(dist.toFixed(1)),
      source: 'Verified Hospital Record',
    });
  }

  list.sort((a, b) => a.distance - b.distance);
  return list;
}

/**
 * Decode Google Maps encoded polyline format into [lat, lon] pairs.
 */
function decodeGooglePolyline(encoded) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += (result & 1) ? ~(result >> 1) : (result >> 1);

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += (result & 1) ? ~(result >> 1) : (result >> 1);
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

/**
 * Calculate real driving route, distance, ETA, and geometry using OSRM or Google Directions API.
 */
async function calculateFacilityRoute({ fromLat, fromLon, toLat, toLon }) {
  if (!isValidCoordPair(fromLat, fromLon) || !isValidCoordPair(toLat, toLon)) {
    const err = new Error('Valid origin and destination GPS coordinates are required.');
    err.code = 'INVALID_COORDS';
    throw err;
  }

  const googleKey = (process.env.GOOGLE_DIRECTIONS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim();
  if (googleKey) {
    try {
      const gUrl =
        `https://maps.googleapis.com/maps/api/directions/json?origin=${fromLat},${fromLon}` +
        `&destination=${toLat},${toLon}&mode=driving&key=${encodeURIComponent(googleKey)}`;
      const gRes = await fetch(gUrl, { signal: AbortSignal.timeout(8000) });
      if (gRes.ok) {
        const gData = await gRes.json();
        const route = gData.routes?.[0];
        const leg = route?.legs?.[0];
        if (gData.status === 'OK' && route && leg) {
          const polyline = route.overview_polyline?.points
            ? decodeGooglePolyline(route.overview_polyline.points)
            : [];
          return {
            provider: 'google_directions',
            distanceKm: parseFloat(((leg.distance?.value || 0) / 1000).toFixed(2)),
            durationMinutes: Math.max(1, Math.round((leg.duration?.value || 60) / 60)),
            polyline,
            steps: Array.isArray(leg.steps)
              ? leg.steps.map((s) => ({
                  instruction: String(s.html_instructions || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
                  distanceMeters: Number(s.distance?.value || 0),
                  durationSeconds: Number(s.duration?.value || 0),
                }))
              : [],
          };
        }
      }
    } catch (_) {
      // Fall back to OSRM below if Google Directions is unavailable
    }
  }

  const osrmUrl =
    `https://router.project-osrm.org/route/v1/driving/${fromLon},${fromLat};${toLon},${toLat}` +
    '?overview=full&geometries=geojson&steps=true';

  const res = await fetch(osrmUrl, {
    headers: { 'User-Agent': 'LifeLinkAI/1.0 (https://lifelink-ai.local)' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const err = new Error(`Routing service returned HTTP ${res.status}`);
    err.code = 'ROUTING_ERROR';
    throw err;
  }

  const data = await res.json();
  const route = data?.routes?.[0];
  if (data?.code !== 'Ok' || !route || !Array.isArray(route.geometry?.coordinates)) {
    const err = new Error('No drivable road route found between your GPS location and the selected facility.');
    err.code = 'ROUTING_ERROR';
    throw err;
  }

  const polyline = route.geometry.coordinates.map(([lon, lat]) => [Number(lat), Number(lon)]);
  const rawSteps = route.legs?.[0]?.steps || [];
  const steps = rawSteps.map((s) => {
    const type = s.maneuver?.type || 'continue';
    const mod = s.maneuver?.modifier ? ` ${s.maneuver.modifier}` : '';
    const road = s.name ? ` onto ${s.name}` : '';
    return {
      instruction: `${type}${mod}${road}`.trim(),
      distanceMeters: Math.round(Number(s.distance || 0)),
      durationSeconds: Math.round(Number(s.duration || 0)),
    };
  });

  return {
    provider: 'osrm',
    distanceKm: parseFloat((Number(route.distance || 0) / 1000).toFixed(2)),
    durationMinutes: Math.max(1, Math.round(Number(route.duration || 60) / 60)),
    polyline,
    steps,
  };
}

module.exports = {
  findNearbyFacilities,
  calculateFacilityRoute,
  reverseGeocodeArea,
  haversineKm,
  isValidCoordPair,
};
