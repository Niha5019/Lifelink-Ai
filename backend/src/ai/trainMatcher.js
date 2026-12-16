const fs = require('fs');
const path = require('path');
const NeuralNetwork = require('./NeuralNetwork');

// Blood Compatibility helper
function checkBloodCompatibility(donor, recipient) {
  if (donor === 'O-') return true;
  if (recipient === 'AB+') return true;
  if (donor === recipient) return true;

  if (donor === 'O+') {
    return ['O+', 'A+', 'B+', 'AB+'].includes(recipient);
  }
  if (donor === 'A+') {
    return ['A+', 'AB+'].includes(recipient);
  }
  if (donor === 'A-') {
    return ['A+', 'A-', 'AB+', 'AB-'].includes(recipient);
  }
  if (donor === 'B+') {
    return ['B+', 'AB+'].includes(recipient);
  }
  if (donor === 'B-') {
    return ['B+', 'B-', 'AB+', 'AB-'].includes(recipient);
  }
  if (donor === 'AB-') {
    return ['AB+', 'AB-'].includes(recipient);
  }
  return false;
}

// Generate simulated donor-matching data
function generateData(count = 2000) {
  const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  const dataset = [];

  for (let i = 0; i < count; i++) {
    const donorBlood = bloodGroups[Math.floor(Math.random() * bloodGroups.length)];
    const recipientBlood = bloodGroups[Math.floor(Math.random() * bloodGroups.length)];

    const compatibility = checkBloodCompatibility(donorBlood, recipientBlood) ? 1.0 : 0.0;
    const distanceKm = Math.random() * 50.0; // 0 to 50 km
    const distanceRatio = Math.max(0, 1.0 - (distanceKm / 50.0)); // 1 is closest, 0 is 50km+

    const availability = Math.random() > 0.15 ? 1.0 : 0.0; // 85% available
    const eligibility = Math.random() > 0.20 ? 1.0 : 0.0; // 80% eligible (e.g. weight, time elapsed)
    const responseProbability = Math.random() * 0.9 + 0.1; // 10% to 100% historical response rate

    const urgencyChoice = Math.random();
    let urgencyRatio = 0.3; // Normal
    if (urgencyChoice > 0.7) urgencyRatio = 1.0; // Critical
    else if (urgencyChoice > 0.4) urgencyRatio = 0.6; // High

    // Output target: overall suitability score (0.0 to 1.0)
    // If incompatible, unavailable, or ineligible, the score drops to 0
    let targetScore = 0.0;
    if (compatibility === 1.0 && availability === 1.0 && eligibility === 1.0) {
      targetScore = (0.45 * distanceRatio) + (0.35 * responseProbability) + (0.2 * urgencyRatio);
      // Bound it
      targetScore = Math.max(0, Math.min(1.0, targetScore));
    }

    dataset.push({
      input: [compatibility, distanceRatio, availability, eligibility, responseProbability, urgencyRatio],
      output: [targetScore]
    });
  }

  return dataset;
}

function train() {
  console.log('Generating training data...');
  const dataset = generateData(2000);

  // Initialize network: 6 input nodes, 8 hidden, 1 output, learning rate 0.05
  const nn = new NeuralNetwork(6, 8, 1, 0.05);

  console.log('Training Donor Matching Neural Network (1500 epochs)...');
  const epochs = 1500;
  for (let epoch = 1; epoch <= epochs; epoch++) {
    // Shuffle dataset
    dataset.sort(() => Math.random() - 0.5);

    let totalError = 0;
    for (const sample of dataset) {
      nn.train(sample.input, sample.output);
      const prediction = nn.feedForward(sample.input).output[0];
      totalError += Math.pow(sample.output[0] - prediction, 2);
    }

    if (epoch % 300 === 0 || epoch === 1) {
      const avgError = (totalError / dataset.length).toFixed(6);
      console.log(`Epoch ${epoch}/${epochs} | Avg Loss: ${avgError}`);
    }
  }

  const modelPath = path.join(__dirname, 'matcher_weights.json');
  fs.writeFileSync(modelPath, nn.save());
  console.log(`Neural network trained and weights saved successfully to: ${modelPath}`);

  // Quick tests
  console.log('\nTesting prediction quality:');
  const testCases = [
    { name: 'Close, Available, Eligible, High Rep, Critical Request', input: [1, 0.9, 1, 1, 0.8, 1.0], expected: 0.94 },
    { name: 'Incompatible Donor', input: [0, 0.9, 1, 1, 0.8, 1.0], expected: 0.0 },
    { name: 'Unavailable Donor', input: [1, 0.9, 0, 1, 0.8, 1.0], expected: 0.0 },
    { name: 'Far Away, Low Response, Normal Urgency', input: [1, 0.2, 1, 1, 0.2, 0.3], expected: 0.22 }
  ];

  for (const tc of testCases) {
    const pred = nn.feedForward(tc.input).output[0];
    console.log(` - ${tc.name}: Expected ~${tc.expected.toFixed(2)}, Predicted: ${pred.toFixed(2)}`);
  }
}

train();
module.exports = { checkBloodCompatibility };
