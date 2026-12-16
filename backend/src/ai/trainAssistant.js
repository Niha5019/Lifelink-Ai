const fs = require('fs');
const path = require('path');
const Classifier = require('./Classifier');

const trainingPhrases = [
  // donation_prep
  { text: "how to prepare for blood donation", label: "donation_prep" },
  { text: "what should I do before donating blood", label: "donation_prep" },
  { text: "what to eat before blood donation", label: "donation_prep" },
  { text: "can I drink coffee before donating", label: "donation_prep" },
  { text: "how much water to drink before donation", label: "donation_prep" },
  { text: "preparation steps for donating blood", label: "donation_prep" },
  { text: "should I sleep well before giving blood", label: "donation_prep" },

  // post_donation
  { text: "what to do after blood donation", label: "post_donation" },
  { text: "what should I eat after donating blood", label: "post_donation" },
  { text: "feeling dizzy after donating blood", label: "post_donation" },
  { text: "post donation care tips", label: "post_donation" },
  { text: "how long to recover after giving blood", label: "post_donation" },
  { text: "can I work out after blood donation", label: "post_donation" },
  { text: "heavy lifting after donating blood", label: "post_donation" },
  { text: "avoid alcohol after blood donation", label: "post_donation" },

  // compatibility
  { text: "who can receive O- blood", label: "compatibility" },
  { text: "can A+ donate to O+", label: "compatibility" },
  { text: "universal blood donor group", label: "compatibility" },
  { text: "blood compatibility rules chart", label: "compatibility" },
  { text: "matching blood groups list", label: "compatibility" },
  { text: "can AB+ receive from O-", label: "compatibility" },
  { text: "who can A- donate to", label: "compatibility" },

  // eligibility
  { text: "am I eligible to donate blood", label: "compatibility" }, // overlap but let's train eligibility separately
  { text: "weight requirements for blood donation", label: "eligibility" },
  { text: "can I donate blood if I have diabetes", label: "eligibility" },
  { text: "age limit for blood donation", label: "eligibility" },
  { text: "can I donate blood with tattoo or piercing", label: "eligibility" },
  { text: "high blood pressure donation eligibility", label: "eligibility" },
  { text: "malaria recovery time before donation", label: "eligibility" },
  { text: "medical conditions that block blood donation", label: "eligibility" },

  // sos_info
  { text: "how to trigger emergency SOS blood request", label: "sos_info" },
  { text: "what is critical high normal SOS level", label: "sos_info" },
  { text: "how does emergency donor broadcast work", label: "sos_info" },
  { text: "how fast do donors get notified during SOS", label: "sos_info" }
];

// Response dictionary mapped to intents
const responseTemplates = {
  donation_prep: "🍉 **Donation Preparation Care Checklist**:\n\n1. **Hydration**: Drink 500ml of water or juice 1-2 hours before donation.\n2. **Healthy Diet**: Eat a low-fat, iron-rich meal (spinach, beans, lean meats). Avoid fatty foods as they can interfere with blood testing.\n3. **Rest**: Get a solid 7-8 hours of sleep the night before.\n4. **Avoid Alcohol/Caffeine**: Refrain from drinking alcohol for 24 hours and avoid excess caffeine before your appointment.\n5. **Documentation**: Bring your Digital Donor QR ID and a government ID.",
  
  post_donation: "🥤 **Post-Donation Recovery Care Checklist**:\n\n1. **Immediate Rest**: Sit or lie down for at least 10-15 minutes after donating.\n2. **Refreshments**: Sip a sweet drink and eat a snack immediately to replenish fluids and blood sugar.\n3. **Hydration**: Drink extra fluids for the next 24-48 hours.\n4. **Avoid Physical Strain**: Do not lift heavy objects or do strenuous workouts for the rest of the day.\n5. **Dizziness Relief**: If you feel dizzy, sit down with your head between your knees or lie down with your legs elevated.",
  
  compatibility: "🔬 **Blood Group Compatibility Rules**:\n\n* **Universal Donor**: **O-** can donate Whole Blood to any other blood type, making it highly critical for emergency SOS situations.\n* **Universal Recipient**: **AB+** can receive blood from any blood type.\n* **Compatible Chart summary**:\n  - **A+** can donate to A+, AB+ | can receive from A+, A-, O+, O-\n  - **B+** can donate to B+, AB+ | can receive from B+, B-, O+, O-\n  - **O+** can donate to O+, A+, B+, AB+ | can receive from O+, O-\n  - **Negative Groups (-)** can only receive negative blood types, but can donate to both positive and negative recipients of their group.",
  
  eligibility: "⚖️ **General Blood Donation Eligibility Criteria**:\n\n1. **Age**: Must be between 18 and 65 years old.\n2. **Weight**: Must weigh at least 50 kg (110 lbs).\n3. **Health Status**: Must feel well and have normal blood pressure.\n4. **Hemoglobin**: Hb levels should be >= 12.5 g/dL.\n5. **Tattoos/Piercings**: Usually requires a deferral period of 3-6 months depending on local regulations.\n6. **Medication**: Diabetics on oral medication can usually donate if stable. Those on insulin or blood thinners may be deferred. Always consult donation-center staff.",
  
  sos_info: "🚨 **Emergency SOS System Guide**:\n\n* **Critical Urgency**: Triggers instant push notifications and Socket.IO alerts to compatible donors within a 10 km radius.\n* **High Urgency**: Broadcasts to compatible donors within 25 km.\n* **Normal Urgency**: Lists requests on the map and donor dashboard.\n* To trigger SOS, go to the SOS tab in the app, select Blood Type, Urgency, Hospital, and tap **Trigger SOS**.",
  
  general: "👋 Hello! I am your LifeLink AI Health Assistant. I can help with:\n\n* **Donation Preparation**: Prep guidelines, what to eat/drink.\n* **Post-Donation Care**: Recovery tips, dealing with dizziness.\n* **Compatibility**: Checking who can donate to whom.\n* **Eligibility**: General age, weight, and health conditions.\n* **Emergency SOS**: Information on our critical broadcast alerts.\n\nAsk me anything!"
};

function train() {
  console.log("Training intent classifier...");
  const classifier = new Classifier();

  // Add training phrases
  for (const item of trainingPhrases) {
    classifier.addDocument(item.text, item.label);
  }

  // Train
  classifier.train();

  const modelPath = path.join(__dirname, 'assistant_weights.json');
  fs.writeFileSync(modelPath, classifier.save());
  console.log(`Intent classifier weights saved to: ${modelPath}`);

  // Test
  console.log("\nTesting chatbot classification:");
  const tests = [
    "What should I drink before donation?",
    "feeling dizzy and lightheaded after giving blood",
    "can O negative donate to A positive",
    "tattoo eligibility rules",
    "how to trigger a critical request",
    "hello computer tell me something"
  ];

  for (const t of tests) {
    const result = classifier.classify(t);
    console.log(` - Query: "${t}" -> Intent: [${result.label}]`);
  }
}

train();

module.exports = { responseTemplates };
