import { describe, expect, it } from "vitest";
import {
  COMMONS_RULES, commonsDate, commonsLicenceOk, commonsPhotoPath, commonsScene, commonsSearchUrl, fromLotRow, mapillaryVerdict, oneLotPerPhoto,
  pickCommonsPhotos, pickLotPhotos, plainText, toLotRow,
  type CommonsPage, type MapillaryImage, type PublicLotRow,
} from "@shared/lib/public-lots";
import type { PublicLot } from "@shared/lib/osm-parking";

// Test values, not real OSM features, Mapillary images or Commons files.
const lot: PublicLot = {
  id: "osm:way/42", name: "Test Lot", lat: 12.9, lng: 77.6, vehicle: "car", layout: "surface",
  access: "public", fee: "paid", capacity: 40, operator: null, opening_hours: null, photos: [],
};
const SB = "https://abc.supabase.co";
const meta = (v: string) => ({ value: v });

function commonsPage(over: Partial<CommonsPage> & { licence?: string; dLat?: number; width?: number; mime?: string; categories?: string; description?: string } = {}): CommonsPage {
  const { licence = "CC BY-SA 4.0", dLat = 0.0005, width = 3000, mime = "image/jpeg", categories = "Car parks in Bengaluru", description = "", ...rest } = over;
  const id = rest.pageid ?? 1001;
  return {
    pageid: id, title: `File:Test lot ${id}.jpg`,
    coordinates: [{ lat: 12.9 + dLat, lon: 77.6 }],
    imageinfo: [{
      url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/Test_street_${id}.jpg`,
      descriptionurl: `https://commons.wikimedia.org/wiki/File:Test_street_${id}.jpg`,
      thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Test_street_${id}.jpg/2048px-Test_street_${id}.jpg`,
      thumbwidth: Math.min(width, 2048), width, height: Math.round(width * 0.75), mime,
      extmetadata: {
        LicenseShortName: meta(licence), LicenseUrl: meta("https://creativecommons.org/licenses/by-sa/4.0"),
        Artist: meta('<a href="//commons.wikimedia.org/wiki/User:Tester">Test &amp; Person</a>'), DateTimeOriginal: meta("2023:05:01 10:00:00"),
        Categories: meta(`${categories}|Self-published work|Files with coordinates missing SDC location of creation`), ImageDescription: meta(description),
      },
    }],
    ...rest,
  };
}

describe("Mapillary answers", () => {
  it("reads the rate limit, which Mapillary sends as HTTP 403, as a reason to wait, not a bad token", () => {
    expect(mapillaryVerdict(403, 'OAuth "Facebook Platform" "invalid_request" "Application request limit reached"', "")).toBe("rate_limited");
    expect(mapillaryVerdict(403, null, '{"error":{"message":"(#4) Application request limit reached","code":4}}')).toBe("rate_limited");
    expect(mapillaryVerdict(200, null, "<html><body>Please log in</body></html>", "text/html")).toBe("rate_limited");
    expect(mapillaryVerdict(429, null, "")).toBe("rate_limited");
    expect(mapillaryVerdict(403, null, "")).toBe("rate_limited");
  });

  it("stops only for a token Mapillary really refuses", () => {
    expect(mapillaryVerdict(401, null, "")).toBe("bad_token");
    expect(mapillaryVerdict(403, null, '{"error":{"message":"Invalid OAuth access token.","code":190}}')).toBe("bad_token");
  });

  it("retries server errors and skips other answers", () => {
    expect(mapillaryVerdict(200, null, '{"data":[]}', "application/json")).toBe("ok");
    expect(mapillaryVerdict(500, null, "")).toBe("retry");
    expect(mapillaryVerdict(400, null, '{"error":{"message":"bad bbox"}}')).toBe("skip");
  });

  it("copies Mapillary photos at 2048 px when there's a link, keeping 1024 px as the fallback", () => {
    const img: MapillaryImage = {
      id: "77", computed_geometry: { coordinates: [77.6, 12.9] }, compass_angle: 0,
      thumb_1024_url: "https://example.test/1024.jpg", thumb_2048_url: "https://example.test/2048.jpg",
    };
    expect(pickLotPhotos([img], lot)[0]).toMatchObject({ thumb_url: "https://example.test/2048.jpg", thumb_small_url: "https://example.test/1024.jpg", width: 2048 });
    expect(pickLotPhotos([{ ...img, thumb_2048_url: undefined }], lot)[0]).toMatchObject({ thumb_url: "https://example.test/1024.jpg", width: 1024 });
  });
});

describe("Wikimedia Commons fallback", () => {
  it("asks Commons for photos around the lot with licence details", () => {
    const u = new URL(commonsSearchUrl(lot));
    expect(u.origin).toBe("https://commons.wikimedia.org");
    expect(u.searchParams.get("ggscoord")).toBe("12.900000|77.600000");
    expect(u.searchParams.get("ggsnamespace")).toBe("6");
    expect(u.searchParams.get("iiurlwidth")).toBe("2048");
    expect(u.searchParams.get("iiextmetadatafilter")).toContain("Categories");
  });

  it("keeps free licences only", () => {
    for (const ok of ["CC BY-SA 4.0", "CC BY 2.0", "CC0", "Public domain", "PD-self"]) expect(commonsLicenceOk(ok)).toBe(true);
    for (const no of ["CC BY-NC-SA 4.0", "CC BY-ND 2.0", "Fair use", "All rights reserved", ""]) expect(commonsLicenceOk(no)).toBe(false);
  });

  it("picks close, large, freely licensed photos of parking and credits the author in plain words", () => {
    const answer = { query: { pages: [
      commonsPage({ pageid: 1, dLat: 0.0012 }),                // ~133 m
      commonsPage({ pageid: 2, dLat: 0.0003 }),                // ~33 m: first
      commonsPage({ pageid: 3, licence: "CC BY-NC 2.0" }),     // not free
      commonsPage({ pageid: 4, dLat: 0.003 }),                 // ~330 m: too far
      commonsPage({ pageid: 5, width: 400 }),                  // too small
      commonsPage({ pageid: 6, mime: "image/png" }),           // not a photo
      commonsPage({ pageid: 7, title: "File:Area map 7.jpg" }), // a map
    ] } };
    const picks = pickCommonsPhotos(answer, lot);
    expect(picks.map((p) => p.id)).toEqual(["2", "1"]);
    expect(picks[0]).toMatchObject({
      scene: "parking", creator: "Test & Person", licence: "CC BY-SA 4.0", licence_url: "https://creativecommons.org/licenses/by-sa/4.0",
      page_url: "https://commons.wikimedia.org/wiki/File:Test_street_2.jpg", width: 2048, captured_at: "2023-05-01T10:00:00.000Z",
    });
    expect(picks[0].thumb_url).toMatch(/^https:\/\/upload\.wikimedia\.org\/.*2048px-/);
    expect(pickCommonsPhotos({}, lot)).toEqual([]);
    expect(pickCommonsPhotos({ query: { pages: { "2": commonsPage({ pageid: 2 }) } } }, lot)).toHaveLength(1);
    expect(plainText("<b>  </b>")).toBeNull();
  });

  // Photos the first fallback stored on real lots in Bengaluru, by title, description and categories.
  const seen = (title: string, categories: string, description = "") =>
    ({ title: `File:${title}`, imageinfo: [{ extmetadata: { Categories: meta(categories), ImageDescription: meta(description) } }] });

  it("only takes photos that say they show parking or a street, never insects, food or the like", () => {
    expect(commonsScene(seen("Protaetia aurichalcea side view.jpg", "Protaetia aurichalcea|Self-published work|Uploaded with Mobile/Android", "Protaetia aurchalcea, Scarabaeidae: Cetoniinae. Bangalore, India"))).toBeNull();
    expect(commonsScene(seen("Papilio crino 236693082.jpg", "Papilio crino|Media from iNaturalist", "Common Banded Peacock Swallowtail (Papilio crino) in India"))).toBeNull();
    expect(commonsScene(seen("Wahlgreniella nervata (Gillette) on a rose stem.jpg", "Aphidinae"))).toBeNull();
    expect(commonsScene(seen("Dahi puri in Bangalore.jpg", "Dahi puri|Street food in Bengaluru", "Dahi puri as served on the streets of Bangalore"))).toBeNull();
    expect(commonsScene(seen("Mobile chaiwala (tea vendor on a motorbike).jpg", "Chai"))).toBeNull();
    expect(commonsScene(seen("OLA S1 Pro Gen 1 Electric Scooter.jpg", "OLA Electric vehicles"))).toBeNull();
    expect(commonsScene(seen("Starbucks Bangalore (11450307004).jpg", "Starbucks Coffee in India|Baristas of Starbucks Coffee"))).toBeNull();
    expect(commonsScene(seen("Wipro Electronic City Campus (13945543164).jpg", "Wipro, Bangalore"))).toBeNull();
    expect(commonsScene(seen("1st Sector, HSR Layout, Bengaluru, Karnataka, India - panoramio.jpg", "Photos from Panoramio|HSR Layout"))).toBeNull();
    expect(commonsScene(seen("Buddha Yoga Mandir, Swabhimaan Park, Sector 3, HSR Layout, Bengaluru.jpg", "Buddhas|HSR Layout|Vitarka mudra"))).toBeNull();

    expect(commonsScene(seen("BETL-BMIC-Hosur- Road-Junction.jpg", "NH 44 (India)|Interchanges in India|Hosur Road"))).toBe("street");
    expect(commonsScene(seen("Traffic at Silk Board.jpg", "Silk Board Junction"))).toBe("street");
    expect(commonsScene(seen("IMG 2041.jpg", "Malleshwaram", "Looking down 8th Cross, Malleshwaram"))).toBe("street");
    expect(commonsScene(seen("Kudlu Gate metro station.jpg", "Namma Metro stations"))).toBe("street");
    expect(commonsScene(seen("Forum Mall car park.jpg", "Forum Mall, Bangalore"))).toBe("parking");
    expect(commonsScene(seen("Area map of Kudlu Gate parking.jpg", "Maps of Bengaluru"))).toBeNull();
  });

  it("keeps street photos within 80 m and parking photos within 200 m", () => {
    const street = { categories: "Hosur Road" };
    const answer = { query: { pages: [
      commonsPage({ pageid: 11, ...street, dLat: 0.0006 }),       // ~67 m street: kept
      commonsPage({ pageid: 12, ...street, dLat: 0.001 }),        // ~111 m street: too far
      commonsPage({ pageid: 13, dLat: 0.0015 }),                  // ~167 m parking: kept, parking first
      commonsPage({ pageid: 14, categories: "Papilio crino", dLat: 0.0001 }), // a butterfly, however close
    ] } };
    expect(pickCommonsPhotos(answer, lot).map((p) => [p.id, p.scene])).toEqual([["13", "parking"], ["11", "street"]]);
  });

  it("never gives a photo another lot already has", () => {
    const answer = { query: { pages: [commonsPage({ pageid: 2, dLat: 0.0003 }), commonsPage({ pageid: 1, dLat: 0.0012 })] } };
    expect(pickCommonsPhotos(answer, lot, 3, new Set(["commons:2"])).map((p) => p.id)).toEqual(["1"]);
    const img: MapillaryImage = { id: "77", computed_geometry: { coordinates: [77.6, 12.9] }, compass_angle: 0, thumb_1024_url: "https://example.test/1024.jpg" };
    expect(pickLotPhotos([img, { ...img, id: "78" }], lot, 3, Date.now(), new Set(["mapillary:77"])).map((p) => p.id)).toEqual(["78"]);
  });

  it("shows a photo two lots share only on the lot it was taken closest to", () => {
    const photo = (id: string, distance_m: number, source?: "commons") => ({ id, url: `/p/${id}.jpg`, creator: null, distance_m, ...(source ? { source } : {}) });
    const a = { ...lot, id: "osm:way/1", photos: [photo("9", 60, "commons"), photo("5", 20)] };
    const b = { ...lot, id: "osm:way/2", photos: [photo("9", 13, "commons"), photo("5", 20, "commons")] };
    const c = { ...lot, id: "osm:way/3", photos: [photo("5", 4)] };
    const [x, y, z] = oneLotPerPhoto([a, b, c]);
    expect(x.photos).toEqual([]);                            // its beetle is closer to lot 2, its Mapillary 5 closer to lot 3
    expect(y.photos.map((p) => p.id)).toEqual(["9", "5"]);   // Commons 5 isn't Mapillary 5
    expect(z).toBe(c);
  });

  it("reads Commons dates the same way whatever the computer's time zone", () => {
    expect(new Date(commonsDate("2023:05:01 10:00:00")).toISOString()).toBe("2023-05-01T10:00:00.000Z");
    expect(new Date(commonsDate("2023-05-01 10:00")).toISOString()).toBe("2023-05-01T10:00:00.000Z");
    expect(new Date(commonsDate("2023-05-01")).toISOString()).toBe("2023-05-01T00:00:00.000Z");
    expect(new Date(commonsDate("2023-05-01T10:00:00+05:30")).toISOString()).toBe("2023-05-01T04:30:00.000Z");
    expect(Number.isNaN(commonsDate("circa 1990"))).toBe(true);
  });

  it("reads stored Commons photos back with their own credit, and never trusts odd links", () => {
    const row: PublicLotRow = {
      ...toLotRow(lot),
      photos: [
        { id: "2", path: commonsPhotoPath("way-42", "2"), creator: "Tester", captured_at: null, heading: null, distance_m: 33, source: "commons",
          page_url: "https://commons.wikimedia.org/wiki/File:Test_street_2.jpg", licence: "CC BY-SA 4.0", licence_url: "https://creativecommons.org/licenses/by-sa/4.0", upscaled: true, vetted: COMMONS_RULES },
        { id: "3", path: "way-42/commons-3.jpg", creator: null, captured_at: null, heading: null, distance_m: 40, source: "commons",
          page_url: "javascript:alert(1)", licence: "CC0", licence_url: "https://evil.test/", vetted: COMMONS_RULES },
      ],
    };
    const [a, b] = fromLotRow(row, SB).photos;
    expect(a).toMatchObject({
      source: "commons", url: `${SB}/storage/v1/object/public/public-lot-photos/way-42/commons-2.jpg`, upscaled: true,
      page_url: "https://commons.wikimedia.org/wiki/File:Test_street_2.jpg", licence: "CC BY-SA 4.0",
    });
    expect(b).toMatchObject({ source: "commons", page_url: null, licence_url: null });
  });

  it("hides Commons photos stored before the street check, until the seed checks them again", () => {
    const old = { id: "81372586", path: "way-1261422251/commons-81372586.jpg", creator: "Someone", captured_at: null, heading: null, distance_m: 13, source: "commons" as const,
      page_url: "https://commons.wikimedia.org/wiki/File:Protaetia_aurichalcea_side_view.jpg", licence: "CC BY-SA 4.0", licence_url: null };
    const mapillary = { id: "123", path: "way-1261422251/123.jpg", creator: "someone", captured_at: null, heading: 0, distance_m: 5 };
    expect(fromLotRow({ ...toLotRow(lot), photos: [old] }, SB).photos).toEqual([]);
    expect(fromLotRow({ ...toLotRow(lot), photos: [{ ...old, vetted: 1 }, mapillary] }, SB).photos.map((p) => p.id)).toEqual(["123"]);
    expect(fromLotRow({ ...toLotRow(lot), photos: [{ ...old, vetted: COMMONS_RULES }] }, SB).photos).toHaveLength(1);
  });
});
