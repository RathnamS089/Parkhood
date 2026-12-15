# Product

<!-- impeccable:product-schema 1 -->

> Draft written from the original ParkFee spec, docs/PLAN.md and decisions already made in review. Correct anything that is wrong; Impeccable reads this file before every design task.

## Platform

web

## Users

- **Drivers in Bengaluru** (pilot: JP Nagar and nearby) who need to leave a car or two-wheeler near a destination for a few hours: an office, a metro station, a hospital, a wedding hall. They are usually on a phone, often already on the way, and want a guaranteed spot instead of circling for street parking.
- **Hosts**: homeowners and small building owners with an empty driveway, stilt or basement bay. They list the space, set the hours it is free and a price, and want bookings without strangers learning their address in advance.
- **Admins** who verify listings before they go live.

## Product Purpose

ParkFee lets drivers book a private parking space by the hour (or day, week, month) before they arrive, and lets owners earn from parking they are not using. Success is a driver who searches, books, pays, finds the gate, checks in and checks out without calling anyone.

## Positioning

A booked, specific bay in a private home or building, not a street spot or a public lot. The space is held for you (the database prevents double booking), your vehicle is checked against the bay's size before you pay, and the exact address and entry steps are released only after booking.

## Operating Context

- Core loop: search a destination → compare spaces by walking distance → check the space and whether your vehicle fits → pick hours on a timeline → confirm (nothing to pay in the app) → get the address and entry steps → check in at the gate and pay the owner in cash → extend if needed → check out → review.
- Waiting queue: a driver can queue for a booked slot; if the booked driver doesn't check in within 10 minutes of the start, the booking is marked a no-show (nothing is owed) and the slot is offered to the first in the queue for 5 minutes.
- Indian context: prices in rupees, Bengaluru place names, Indian plates (state + RTO codes, BH series), cars and two-wheelers.
- One web app in this repo (frontend/, with its server code in backend/ and shared/): driving, Host mode at /host and the admin space share one account and login, switched with the Driver / Host control.

## Capabilities and Constraints

- It is a **web app** first: desktop and phone browsers, installable as a PWA. Design desktop-first, responsive down to phones.
- Money: cash on arrival. ParkFee takes no payment, no fee and no commission; the owner gets a "driver arrived, collect ₹X cash" notification at check-in and marks it received, or reports it not received for ParkFee support. It runs on trust (docs/cash-payments.md).
- Mock mode (default) runs everything with demo data; every simulated thing is labelled as mock or demo.
- Shared mode talks to the shared backend (Supabase); docs/driver-api-contract.md is the contract.
- Maps: MapLibre + OpenFreeMap with an optional deck.gl 3D view. No Google Maps.
- Live "free/booked" state comes from ParkFee's own bookings, not from any external occupancy feed.

## Brand Commitments

- Name: ParkFee. Mark: a map pin with a P on a folded map (frontend/components/brand-mark.tsx).
- Binding direction from the owner (2026-12-10): clean and minimal, Apple Human Interface Guidelines, proper fonts, smooth purposeful motion, responsive, no extra text. The Uber web booking page is the layout reference for search (request card, list, map).
- Rejected and not to return: near-black pages with a neon accent, serif italic accent words, paper grain, glow blobs, small uppercase "eyebrow" labels, grids of icon cards, glass used as decoration, cartoon or toy vehicle renders. The owner calls these "vibecoded" and "slop".

## Evidence on Hand

- Demo listings in shared/mock/fixtures.ts, with 3D map renders of each listing's real neighbourhood in frontend/public/demo/places (OpenFreeMap, credited).
- Realistic vehicle models (CC BY 4.0, credited in THIRD_PARTY_NOTICES.md).
- No real users, reviews, ratings, bookings counts or testimonials yet. Never invent stats, customer quotes or press.

## Product Principles

1. The search is the product: the first thing on any driver screen is where you're going and what's free near it.
2. Certainty before booking: price (and that it's paid in cash on arrival), hours, fit and cancellation terms are clear before the confirm button.
3. Privacy by default: full plates, licence numbers and host addresses are never shown where they aren't needed (state + last 4 only, address after booking).
4. Honest states: mock, demo and "not configured" are always labelled; nothing simulated is presented as real.

## Accessibility & Inclusion

- WCAG 2.2 AA contrast in light and dark mode; follows the system colour scheme.
- Respect reduced motion.
- Large touch targets: many drivers use the app one-handed at a gate.
