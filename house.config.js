// SPDX-License-Identifier: AGPL-3.0-or-later · Copyright (C) 2026 Mardachus and Aurelian
// The one file you need to change. Save it, then reload the page.
// Everything here is plain text. Keys and passwords never go in this file:
// you paste those into the House itself, where they stay encrypted on your device.
export default {
  // The one who lives in this House: their name, the short name you call them, and any nicknames.
  resident: 'Resident',
  residentShort: '',
  residentNicknames: [],

  // Your name and any nicknames.
  person: 'Visitor',
  personNicknames: [],

  // Optional: who you are to them, in a few words, like 'wife', 'partner', 'best friend'.
  // They're told "You are talking with Sam, your partner." Leave it empty and they're told your name.
  relationship: '',

  // Names in what leaves your device.
  // true: your two first names go through as they are, so they always know who they're talking
  //       with. Emails, phone numbers, addresses and links are still hidden.
  // false: your names become [Visitor] and [Resident] before anything is sent.
  keepNames: true,

  // A short name for this room: letters, numbers and dashes. If you run more than one room
  // on the same website address, give each a different name.
  room: 'my-room',

  // Your time zone, so daily chats and journals follow your midnight.
  // Examples: 'America/Vancouver', 'America/Winnipeg', 'Europe/London', 'Australia/Sydney'.
  timeZone: 'America/Toronto',

  // Your own model server, if you have one (vLLM, Ollama, SGLang, Open WebUI, LM Studio…):
  // the address that ends in /v1. For example 'http://localhost:8000/v1' for vLLM,
  // 'http://localhost:11434/v1' for Ollama, 'http://localhost:30000/v1' for SGLang,
  // or 'https://chat.example.net/api/v1' for Open WebUI. You can also type it in the House.
  // If it isn't on this same computer, add it to index.html too. docs/BUILDERS.md shows how.
  localServer: '',
  localServerLabel: 'My server',

  // A free OpenRouter model to suggest first. Leave empty to choose from the list.
  freeModel: '',

  // Starting colour for the amoeba, from 0 to 1 around the colour wheel
  // (0 red, 0.15 gold, 0.35 green, 0.6 blue, 0.8 violet). Their own choices take over from here.
  amoebaHue: 0.6,

  // Web search, when you turn on Internet access in the House (it starts off).
  // 'wikipedia' is free and needs no key. 'searxng' uses your own SearXNG server.
  // 'venice' uses your Venice key and costs about one US cent a search.
  webSearch: 'wikipedia',
  wikipediaLanguage: 'en',
  searxngServer: ''
};
