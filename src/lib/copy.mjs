/** Plain words for the screens. Keep sentences short. */

export const APP_NAME = "Marshall Carrier Finder";

export const STRINGS = {
  subtitle: "Which company will take this home?",
  step1: "Step 1: What kind of policy?",
  step2: "Step 2: Tell us about the home.",
  step3: "Step 3: See who will take it.",
  findButton: "Find who will take it",
  yes: "Yes, they will take it",
  maybe: "Maybe, ask the carrier first",
  no: "No, they won't take it",
  blankHelp: "Leave a box blank if you do not know. A blank box does not mean no.",
  factsLabel: "Or type the facts in one sentence.",
  factsExample:
    "Example: this house has a 16 year old roof, 21 year old water heater and no prior coverage. who will take it?",
  askLabel: "Ask in one sentence.",
  askEmpty: "Type a question. We answer only from our guides and office rules.",
  askButton: "Get the answer",
  footer: "For our office only. Always check with the carrier before you sell the policy.",
  staffTitle: "Marshall staff only",
  staffBody:
    "This site is for people who work at Marshall. Sign in with your work email. It must end with @marshallig.com.",
  sureGuide: "Sure: from the carrier's guide",
  sureOffice: "Sure: from an office rule",
  sureEmail: "Sure: from the company's email",
  prettySure: "Pretty sure: from an older guide",
  notSureList: "Not sure: old list, check first",
  notChecked: "Not checked yet",
  roofTypePrompt: "Tell us the roof type to be sure.",
  roofTypeMore: "A shingle roof and a tile roof can have different age limits.",
  guideSilent: "The guide does not say.",
  fallback: "Not in our guides. Verify with the carrier's underwriter.",
  copyNote: "Copy a note",
  copied: "Copied",
  flag: "This looks wrong",
  helped: "This helped",
  notHelped: "This did not help",
  openGuide: "Open guide",
  coverageGloss: "Coverage A is the insurance on the house itself.",
  bopGloss: "A BOP is a business package. It covers the building and injuries together.",
  nfipGloss: "NFIP is the government flood plan.",
  officeGloss: "An office rule is a rule from our office, not from a guide.",
  adminOnly: "This page is for office admins.",
  previewSave: "This is a preview. We did not save that.",
  testBanner: "Test sign-in on this computer. The live site checks your work email.",
  moreTypes: "More policy types",
  county: "County",
  yearBuilt: "Year the home was built",
  roofType: "Roof type",
  roofTypeHelp: "Shingle, tile, metal, or flat.",
  roofAge: "Roof age in years",
  coverage: "Coverage A",
  coverageHelp: "This is the amount of insurance on the house itself.",
  occupancy: "Who lives there?",
  construction: "What is the house made of?",
  claims: "How many claims in the last 5 years?",
  coast: "How far from the ocean? (feet)",
  coastHelp: "Leave this blank if you do not know.",
  pool: "Pool?",
  trampoline: "Trampoline?",
  dog: "Dog?",
  yesWord: "Yes",
  noWord: "No",
  carriers: "Companies",
  ask: "Ask",
  find: "Find",
  grid: "Chart",
  admin: "Admin",
  emptyFind: "Pick a policy type. Then tell us about the home.",
  conflictNote: "Two sources do not match. We used the newer one. Please check.",
  sheetOnly: "Not sure: old list, check first. We do not use the old list to say yes or no.",
  needCounty: "Tell us the county to be sure.",
  needRebuild: "Tell us the rebuild cost to be sure.",
  rebuildGloss: "Coverage A must be 100 to 125 percent of the rebuild cost.",
};

export const LINE_CHOICES = [
  { id: "HO3", label: "Home I live in", help: "A normal house. This is an HO3 policy." },
  { id: "HO6", label: "Condo", help: "A condo unit. This is an HO6 policy." },
  { id: "HO4", label: "Renters", help: "The tenant's things, not the building. This is an HO4 policy." },
  { id: "DP3", label: "Rental house", help: "A house the owner rents out. This is a DP3 policy." },
  { id: "flood", label: "Flood", help: "Water from a flood, not a burst pipe." },
  { id: "BOP", label: "Business package", help: "A BOP covers the building and injuries together." },
];

export const MORE_LINES = [
  { id: "HO5", label: "Better home", help: "Like a home policy, with wider coverage. This is an HO5." },
  { id: "DP1", label: "Basic rental", help: "A simpler rental policy. This is a DP1." },
  { id: "wind-only", label: "Wind only", help: "Only wind and hurricane, not fire or theft." },
  { id: "GL", label: "Liability", help: "Covers injuries, not the building. This is GL." },
  { id: "liquor", label: "Liquor", help: "For a business that sells alcohol." },
  { id: "commercial property", label: "Business building", help: "The building only, not injuries." },
  { id: "commercial auto", label: "Work trucks", help: "Cars and trucks the business uses." },
  { id: "personal auto", label: "Family car", help: "A personal auto policy." },
  { id: "umbrella (personal/commercial)", label: "Umbrella", help: "Extra liability on top of other policies." },
  { id: "WC", label: "Workers comp", help: "Covers employees who get hurt at work." },
  { id: "builders risk", label: "Builders risk", help: "A building while it is being built." },
  { id: "inland marine", label: "Tools and equipment", help: "Tools that move from job to job." },
  { id: "professional/E&O", label: "Professional", help: "If a work mistake causes a loss." },
  { id: "condo association", label: "Condo building", help: "The shared condo building, not one unit." },
];

export const ROOF_OPTIONS = [
  { id: "", label: "I do not know" },
  { id: "shingle", label: "Shingle" },
  { id: "architectural", label: "Architectural shingle" },
  { id: "3tab", label: "3-tab shingle" },
  { id: "tile", label: "Tile" },
  { id: "metal", label: "Metal" },
  { id: "flat", label: "Flat" },
  { id: "wood", label: "Wood shake" },
];

export const OCCUPANCY_OPTIONS = [
  { id: "", label: "I do not know" },
  { id: "owner", label: "The owner lives there" },
  { id: "tenant", label: "A renter lives there" },
  { id: "seasonal", label: "They live there part of the year" },
  { id: "vacant", label: "No one lives there" },
  { id: "renovation", label: "It is being fixed up" },
];

export const CONSTRUCTION_OPTIONS = [
  { id: "", label: "I do not know" },
  { id: "frame", label: "Wood frame" },
  { id: "masonry", label: "Block or brick" },
  { id: "log", label: "Log" },
];

export const COUNTIES = [
  "Alachua", "Baker", "Bay", "Bradford", "Brevard", "Broward", "Calhoun", "Charlotte",
  "Citrus", "Clay", "Collier", "Columbia", "DeSoto", "Dixie", "Duval", "Escambia",
  "Flagler", "Franklin", "Gadsden", "Gilchrist", "Glades", "Gulf", "Hamilton", "Hardee",
  "Hendry", "Hernando", "Highlands", "Hillsborough", "Holmes", "Indian River", "Jackson",
  "Jefferson", "Lafayette", "Lake", "Lee", "Leon", "Levy", "Liberty", "Madison", "Manatee",
  "Marion", "Martin", "Miami-Dade", "Monroe", "Nassau", "Okaloosa", "Okeechobee", "Orange",
  "Osceola", "Palm Beach", "Pasco", "Pinellas", "Polk", "Putnam", "Santa Rosa", "Sarasota",
  "Seminole", "St. Johns", "St. Lucie", "Sumter", "Suwannee", "Taylor", "Union", "Volusia",
  "Wakulla", "Walton", "Washington",
];

/** Sentences we grade. The required fallback sentence is separate. */
export function uiSentences() {
  const bits = Object.values(STRINGS).filter((s) => typeof s === "string");
  const labels = [...LINE_CHOICES, ...MORE_LINES, ...ROOF_OPTIONS, ...OCCUPANCY_OPTIONS, ...CONSTRUCTION_OPTIONS]
    .flatMap((x) => [x.label, x.help].filter(Boolean));
  return [...bits, ...labels];
}

export function answerTemplates() {
  return [
    "No, they won't take it. Travelers will not write a BOP. A BOP is a business package. It covers the building and injuries together.",
    "From: Agency rule (Bryce), checked December 14, 2026.",
    "No, they won't take it. Orion180 will not take flood when a renter lives there. They only take a home the owner lives in.",
    "Yes, they will take it. Selective (NFIP) will take this flood. NFIP is the government flood plan.",
    "Stand needs Coverage A of at least $750,000 in Broward. You entered $600,000.",
    "Coverage A is the insurance on the house itself.",
    "Tell us the roof type to be sure. A shingle roof and a tile roof can have different age limits.",
    "The guide does not say about the water heater age.",
    "The guide does not say about a gap in coverage.",
    "The water heater must be 15 years old or less. This one is 21.",
    "Ask them first. There is no prior coverage.",
    "A shingle roof can be up to 15 years old. This roof is 16. That is too old.",
    "They will not take single strand aluminum wiring.",
    "Two sources do not match. We used the newer one. Please check.",
    "Not sure: old list, check first. We do not use the old list to say yes or no.",
    STRINGS.fallback,
  ];
}
