class NeuralNetwork {
  constructor(inputNodes, hiddenNodes, outputNodes, learningRate = 0.1) {
    this.inputNodes = inputNodes;
    this.hiddenNodes = hiddenNodes;
    this.outputNodes = outputNodes;
    this.learningRate = learningRate;

    // Randomize weights and biases between -1 and 1
    this.weights_ih = Array.from({ length: this.hiddenNodes }, () =>
      Array.from({ length: this.inputNodes }, () => Math.random() * 2 - 1)
    );
    this.weights_ho = Array.from({ length: this.outputNodes }, () =>
      Array.from({ length: this.hiddenNodes }, () => Math.random() * 2 - 1)
    );
    this.bias_h = Array.from({ length: this.hiddenNodes }, () => Math.random() * 2 - 1);
    this.bias_o = Array.from({ length: this.outputNodes }, () => Math.random() * 2 - 1);
  }

  // Sigmoid activation
  static sigmoid(x) {
    return 1 / (1 + Math.exp(-x));
  }

  // Derivative of sigmoid
  static dsigmoid(y) {
    return y * (1 - y); // y is already sigmoid(x)
  }

  feedForward(inputArray) {
    // Hidden layer outputs
    let hidden = [];
    for (let i = 0; i < this.hiddenNodes; i++) {
      let sum = 0;
      for (let j = 0; j < this.inputNodes; j++) {
        sum += inputArray[j] * this.weights_ih[i][j];
      }
      sum += this.bias_h[i];
      hidden[i] = NeuralNetwork.sigmoid(sum);
    }

    // Output layer outputs
    let output = [];
    for (let i = 0; i < this.outputNodes; i++) {
      let sum = 0;
      for (let j = 0; j < this.hiddenNodes; j++) {
        sum += hidden[j] * this.weights_ho[i][j];
      }
      sum += this.bias_o[i];
      output[i] = NeuralNetwork.sigmoid(sum);
    }

    return { hidden, output };
  }

  train(inputArray, targetArray) {
    // 1. Forward Pass
    let { hidden, output } = this.feedForward(inputArray);

    // 2. Calculate Output Errors
    // error = target - output
    let outputErrors = [];
    for (let i = 0; i < this.outputNodes; i++) {
      outputErrors[i] = targetArray[i] - output[i];
    }

    // 3. Calculate Hidden Errors
    let hiddenErrors = [];
    for (let i = 0; i < this.hiddenNodes; i++) {
      let error = 0;
      for (let j = 0; j < this.outputNodes; j++) {
        error += outputErrors[j] * this.weights_ho[j][i];
      }
      hiddenErrors[i] = error;
    }

    // 4. Update Weights Hidden-to-Output
    for (let i = 0; i < this.outputNodes; i++) {
      let gradient = outputErrors[i] * NeuralNetwork.dsigmoid(output[i]) * this.learningRate;
      this.bias_o[i] += gradient;
      for (let j = 0; j < this.hiddenNodes; j++) {
        this.weights_ho[i][j] += gradient * hidden[j];
      }
    }

    // 5. Update Weights Input-to-Hidden
    for (let i = 0; i < this.hiddenNodes; i++) {
      let gradient = hiddenErrors[i] * NeuralNetwork.dsigmoid(hidden[i]) * this.learningRate;
      this.bias_h[i] += gradient;
      for (let j = 0; j < this.inputNodes; j++) {
        this.weights_ih[i][j] += gradient * inputArray[j];
      }
    }
  }

  save() {
    return JSON.stringify({
      inputNodes: this.inputNodes,
      hiddenNodes: this.hiddenNodes,
      outputNodes: this.outputNodes,
      learningRate: this.learningRate,
      weights_ih: this.weights_ih,
      weights_ho: this.weights_ho,
      bias_h: this.bias_h,
      bias_o: this.bias_o
    });
  }

  load(jsonString) {
    const data = JSON.parse(jsonString);
    this.inputNodes = data.inputNodes;
    this.hiddenNodes = data.hiddenNodes;
    this.outputNodes = data.outputNodes;
    this.learningRate = data.learningRate;
    this.weights_ih = data.weights_ih;
    this.weights_ho = data.weights_ho;
    this.bias_h = data.bias_h;
    this.bias_o = data.bias_o;
  }
}

module.exports = NeuralNetwork;
