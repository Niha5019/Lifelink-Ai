const fs = require('fs');
const path = require('path');
const NeuralNetwork = require('./NeuralNetwork');

// Generate simulated stock shortage history
function generateShortageData(count = 1500) {
  const dataset = [];

  for (let i = 0; i < count; i++) {
    const stockRatio = Math.random(); // 0 to 1 (0 to 50 units)
    const demandRatio = Math.random(); // 0 to 1 (0 to 80 units requested)
    const donationsRatio = Math.random(); // 0 to 1 (0 to 60 units donated)
    const emergencyRatio = Math.random(); // 0 to 1 (0 to 10 SOS requests)
    const seasonalFactor = Math.random(); // 0 to 1 (e.g. summer/monsoon disease trends, winter drops)

    // Formula for target shortage risk
    // High risk when stock is low, demand is high, emergency is high, and donations are low
    let riskScore = (1.0 - stockRatio) * 0.4 + 
                    (demandRatio) * 0.3 + 
                    (emergencyRatio) * 0.2 + 
                    (1.0 - donationsRatio) * 0.1;
    
    // Add seasonal impact
    riskScore += (seasonalFactor - 0.5) * 0.1;

    // Normalize target score between 0.0 and 1.0
    riskScore = Math.max(0, Math.min(1.0, riskScore));

    dataset.push({
      input: [stockRatio, demandRatio, donationsRatio, emergencyRatio, seasonalFactor],
      output: [riskScore]
    });
  }

  return dataset;
}

function train() {
  console.log('Generating shortage training data...');
  const dataset = generateShortageData(1500);

  // 5 inputs: stock, demand, donations, emergencies, seasonal factor
  // 6 hidden nodes, 1 output
  const nn = new NeuralNetwork(5, 6, 1, 0.05);

  console.log('Training Blood Shortage Predictor Network (1200 epochs)...');
  const epochs = 1200;
  for (let epoch = 1; epoch <= epochs; epoch++) {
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

  const modelPath = path.join(__dirname, 'shortage_weights.json');
  fs.writeFileSync(modelPath, nn.save());
  console.log(`Shortage predictor network trained and weights saved to: ${modelPath}`);

  // Test cases
  console.log('\nTesting shortage predictions:');
  const testCases = [
    { name: 'Critical Stock, High Demand, High SOS', input: [0.05, 0.9, 0.1, 0.85, 0.5], expected: 0.9 },
    { name: 'Abundant Stock, Low Demand, No SOS', input: [0.95, 0.1, 0.8, 0.0, 0.5], expected: 0.1 }
  ];

  for (const tc of testCases) {
    const pred = nn.feedForward(tc.input).output[0];
    console.log(` - ${tc.name}: Expected ~${tc.expected.toFixed(2)}, Predicted: ${pred.toFixed(2)}`);
  }
}

train();
