// Custom medical health report parser and evaluator

function extractValue(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      const val = parseFloat(match[1].replace(/,/g, ''));
      if (!isNaN(val)) return val;
    }
  }
  return null;
}

function getHemoglobinRange(sex) {
  const cleanSex = typeof sex === 'string' ? sex.trim().toLowerCase() : '';
  if (cleanSex === 'female') return { min: 12.0, max: 15.5, label: '12.0 - 15.5', source: 'Age/sex-adjusted standard reference range (Female)' };
  if (cleanSex === 'male') return { min: 13.5, max: 17.5, label: '13.5 - 17.5', source: 'Age/sex-adjusted standard reference range (Male)' };
  return { min: 12.0, max: 17.5, label: '12.0 - 17.5', source: 'Standard adult reference range (sex not specified)' };
}

function analyzeReportText(reportText, patientContext = {}) {
  if (!reportText) {
    return { error: 'No report text provided.' };
  }

  const hemoglobinPatterns = [
    /(?:hemoglobin|hb|haemoglobin)[^0-9]*?(\d+(?:\.\d+)?)/i,
    /(?:total\s*hemoglobin)[^0-9]*?(\d+(?:\.\d+)?)/i
  ];
  const plateletsPatterns = [
    /(?:platelet|platelets|plt|platelet\s*count)[^0-9]*?(\d+(?:,\d+)?|\d+(?:\.\d+)?)/i,
    /(?:plt\s*count)[^0-9]*?(\d+(?:,\d+)?|\d+(?:\.\d+)?)/i
  ];
  const wbcPatterns = [
    /(?:wbc|white\s*blood\s*cell|w\.b\.c|leukocytes|total\s*leukocyte\s*count|tlc)[^0-9]*?(\d+(?:,\d+)?|\d+(?:\.\d+)?)/i
  ];
  const rbcPatterns = [
    /(?:rbc|red\s*blood\s*cell|r\.b\.c|erythrocytes)[^0-9]*?(\d+(?:\.\d+)?)/i
  ];

  const hemoglobin = extractValue(reportText, hemoglobinPatterns);
  let platelets = extractValue(reportText, plateletsPatterns);
  let wbc = extractValue(reportText, wbcPatterns);
  const rbc = extractValue(reportText, rbcPatterns);

  if (platelets && platelets < 1000) platelets = platelets * 1000;
  if (wbc && wbc < 50) wbc = wbc * 1000;

  const parameters = [];
  const observations = [];
  const questionsForDoctor = [];
  const precautionsAndLifestyle = [];
  const emergencyWarningSigns = [];
  const missingInformation = [];

  if (!patientContext.age) missingInformation.push('Age was not provided; laboratory reference ranges can vary by age.');
  if (!patientContext.sex) missingInformation.push('Biological sex was not provided; red cell and hemoglobin thresholds differ by sex.');

  let donationEligibility = 'Values Extracted – Pending Medical Staff Approval';

  if (hemoglobin !== null) {
    const hbRange = getHemoglobinRange(patientContext.sex);
    let status = 'Normal';
    let concernLevel = 'Low concern';
    let simpleExplanation = 'Hemoglobin is the protein inside red blood cells that carries oxygen throughout your body.';
    const possibleReasons = [];

    if (hemoglobin < 7.0) {
      status = 'Critical / Requires urgent medical attention';
      concernLevel = 'High concern';
      simpleExplanation = 'Your hemoglobin value appears critically low, meaning your blood may carry far less oxygen than your body needs.';
      possibleReasons.push('Severe anemia', 'Recent or ongoing blood loss', 'Nutritional deficiency or underlying bone marrow/chronic condition');
      emergencyWarningSigns.push('Critically low hemoglobin (< 7.0 g/dL): Seek urgent medical evaluation, especially if experiencing dizziness, chest pain, or shortness of breath.');
      donationEligibility = 'Urgent Medical Review Recommended – Donation Not Advised';
    } else if (hemoglobin < hbRange.min) {
      status = 'Low';
      concernLevel = hemoglobin < 10.0 ? 'High concern' : 'Moderate concern';
      simpleExplanation = `Your hemoglobin (${hemoglobin} g/dL) is below the reference range (${hbRange.label} g/dL). Low hemoglobin reduces oxygen delivery and often causes fatigue.`;
      possibleReasons.push('Low iron, vitamin B12, or folate intake', 'Blood loss', 'Chronic inflammation or hydration changes');
      questionsForDoctor.push('Should I check serum ferritin, iron, and vitamin B12 to find the reason for lower hemoglobin?');
      precautionsAndLifestyle.push('Include iron-rich foods (leafy greens, lentils, beans, lean meats) paired with vitamin C foods to support healthy blood counts.');
      if (hemoglobin < 12.5) donationEligibility = 'Temporarily Deferred (Low Hemoglobin)';
    } else if (hemoglobin > 20.0) {
      status = 'Critical / Requires urgent medical attention';
      concernLevel = 'High concern';
      possibleReasons.push('Markedly elevated red cell mass or severe dehydration');
      emergencyWarningSigns.push('Markedly elevated hemoglobin: Prompt medical review is advised.');
      donationEligibility = 'Urgent Medical Review Recommended – Donation Not Advised';
    } else if (hemoglobin > hbRange.max) {
      status = 'High';
      concernLevel = 'Moderate concern';
      simpleExplanation = `Your hemoglobin (${hemoglobin} g/dL) is above the reference range (${hbRange.label} g/dL).`;
      possibleReasons.push('Dehydration (concentrated blood sample)', 'Smoking or high altitude adaptation', 'Elevated red blood cell production');
      questionsForDoctor.push('Could dehydration explain this higher hemoglobin value, or is a repeat CBC needed?');
      precautionsAndLifestyle.push('Stay well hydrated unless your doctor has advised fluid restriction.');
    }

    parameters.push({
      name: 'Hemoglobin',
      value: String(hemoglobin),
      unit: 'g/dL',
      referenceRange: hbRange.label,
      referenceRangeSource: hbRange.source,
      status,
      concernLevel,
      simpleExplanation,
      possibleReasons
    });
    observations.push(`Hemoglobin: ${hemoglobin} g/dL (${status})`);
  }

  if (wbc !== null) {
    let status = 'Normal';
    let concernLevel = 'Low concern';
    let simpleExplanation = 'White blood cells (WBCs) are your immune system cells that help protect against infections.';
    const possibleReasons = [];

    if (wbc < 1500 || wbc > 30000) {
      status = 'Critical / Requires urgent medical attention';
      concernLevel = 'High concern';
      possibleReasons.push('Significant immune suppression or severe inflammatory/hematologic response');
      emergencyWarningSigns.push('Critically abnormal WBC count: Seek prompt medical care, especially if you have fever, chills, or weakness.');
      donationEligibility = 'Urgent Medical Review Recommended – Donation Not Advised';
    } else if (wbc < 4000) {
      status = 'Low';
      concernLevel = 'Moderate concern';
      simpleExplanation = `Your WBC count (${wbc.toLocaleString()} /mcL) is below typical adult limits (4,000 - 11,000 /mcL).`;
      possibleReasons.push('Recent viral infection recovery', 'Nutritional deficiencies', 'Medication effect or immune suppression');
      questionsForDoctor.push('Does my lower WBC count require a repeat blood count or differential review?');
      donationEligibility = 'Temporarily Deferred (Low immune defense)';
    } else if (wbc > 11000) {
      status = 'High';
      concernLevel = 'Moderate concern';
      simpleExplanation = `Your WBC count (${wbc.toLocaleString()} /mcL) is above typical adult limits (4,000 - 11,000 /mcL).`;
      possibleReasons.push('Active bacterial or viral infection', 'Inflammation or tissue stress', 'Physical stress or certain medications');
      questionsForDoctor.push('Could my elevated WBC count reflect an active infection or inflammation?');
      donationEligibility = 'Temporarily Deferred (Active infection risk)';
    }

    parameters.push({
      name: 'White Blood Cell Count (WBC)',
      value: wbc.toLocaleString(),
      unit: '/mcL',
      referenceRange: '4,000 - 11,000',
      referenceRangeSource: 'Standard adult reference range (not printed on report)',
      status,
      concernLevel,
      simpleExplanation,
      possibleReasons
    });
    observations.push(`WBC Count: ${wbc.toLocaleString()} /mcL (${status})`);
  }

  if (platelets !== null) {
    let status = 'Normal';
    let concernLevel = 'Low concern';
    let simpleExplanation = 'Platelets are tiny blood fragments that help your blood clot and stop bleeding.';
    const possibleReasons = [];

    if (platelets < 50000 || platelets > 1000000) {
      status = 'Critical / Requires urgent medical attention';
      concernLevel = 'High concern';
      possibleReasons.push('Severe platelet reduction (bleeding risk) or marked platelet elevation');
      emergencyWarningSigns.push('Critically abnormal platelet count: Seek urgent medical review, especially for easy bruising, bleeding gums, or nosebleeds.');
      donationEligibility = 'Urgent Medical Review Recommended – Donation Not Advised';
    } else if (platelets < 150000) {
      status = 'Low';
      concernLevel = 'Moderate concern';
      simpleExplanation = `Your platelet count (${platelets.toLocaleString()} /mcL) is lower than the typical 150,000 - 450,000 /mcL range.`;
      possibleReasons.push('Recent viral illness (such as dengue or other viral fevers)', 'Vitamin deficiency or medication reaction', 'Platelet clumping in the sample tube');
      questionsForDoctor.push('Should my platelet count be repeated to verify whether it is stable or recovering?');
      precautionsAndLifestyle.push('Avoid high-impact injury risks until your physician reviews low platelet levels.');
      donationEligibility = 'Temporarily Deferred (Low Platelet Count)';
    } else if (platelets > 450000) {
      status = 'High';
      concernLevel = 'Moderate concern';
      simpleExplanation = `Your platelet count (${platelets.toLocaleString()} /mcL) is higher than typical limits (150,000 - 450,000 /mcL).`;
      possibleReasons.push('Reactive inflammation or recent infection', 'Iron deficiency', 'Post-recovery bone marrow response');
      questionsForDoctor.push('What follow-up is recommended for an elevated platelet count?');
    }

    parameters.push({
      name: 'Platelet Count',
      value: platelets.toLocaleString(),
      unit: '/mcL',
      referenceRange: '150,000 - 450,000',
      referenceRangeSource: 'Standard adult reference range (not printed on report)',
      status,
      concernLevel,
      simpleExplanation,
      possibleReasons
    });
    observations.push(`Platelet Count: ${platelets.toLocaleString()} /mcL (${status})`);
  }

  if (rbc !== null) {
    const status = rbc < 4.0 ? 'Low' : (rbc > 6.1 ? 'High' : 'Normal');
    const concernLevel = status === 'Normal' ? 'Low concern' : 'Moderate concern';
    parameters.push({
      name: 'Red Blood Cell Count (RBC)',
      value: String(rbc),
      unit: 'million/mcL',
      referenceRange: '4.0 - 6.1',
      referenceRangeSource: 'Standard adult reference range (not printed on report)',
      status,
      concernLevel,
      simpleExplanation: 'Red blood cells carry oxygen from your lungs to tissues throughout your body.',
      possibleReasons: status === 'Normal' ? [] : ['Hydration shifts', 'Nutritional factors (iron/B12/folate)', 'Red cell turnover differences']
    });
    observations.push(`RBC Count: ${rbc} million/mcL (${status})`);
  }

  const readable = parameters.length > 0;
  const abnormalCount = parameters.filter((p) => p.status !== 'Normal').length;
  const hasCritical = parameters.some((p) => p.status === 'Critical / Requires urgent medical attention');

  let reportSummary = 'Mostly normal';
  if (!readable) {
    reportSummary = 'Some values need attention';
    missingInformation.push('No standard CBC numbers were recognized in manual text. Upload your PDF/JPG/PNG lab report or enter full lab parameter values with units.');
  } else if (hasCritical) {
    reportSummary = 'Urgent medical review recommended';
  } else if (abnormalCount >= 3) {
    reportSummary = 'Several abnormal values';
  } else if (abnormalCount >= 1) {
    reportSummary = 'Some values need attention';
  }

  if (precautionsAndLifestyle.length === 0 && readable) {
    precautionsAndLifestyle.push('Maintain balanced hydration, whole nutritious foods, and regular sleep before routine follow-up tests.');
  }

  return {
    analysisMode: 'rule_fallback',
    readable,
    reportSummary,
    overallSummaryText: readable
      ? `Reviewed ${parameters.length} extracted parameter(s): ${abnormalCount} flagged for attention.`
      : 'No medical parameters could be extracted cleanly from the provided text.',
    urgentCareRequired: hasCritical || emergencyWarningSigns.length > 0,
    emergencyWarningSigns,
    parameters,
    precautionsAndLifestyle,
    whenToConsultDoctor: hasCritical
      ? 'Please seek urgent medical evaluation promptly with this lab report.'
      : abnormalCount > 0
        ? 'Schedule a medical consultation to review the flagged results in context of your symptoms and medical history.'
        : 'Routine physician review during your regular checkup is appropriate unless you have new symptoms.',
    nextStepsAndFollowUp: readable
      ? 'Keep a copy of your original lab report (with printed laboratory units and reference intervals) for your doctor to decide if follow-up testing is needed.'
      : 'Upload a clear PDF, JPG, JPEG, or PNG medical report or paste complete parameter lines (name, value, unit, reference range).',
    missingInformation,
    questionsForDoctor,
    educationalDisclaimer: 'Educational assistance only — this is not a medical diagnosis and never prescribes medicines or dosages. Please consult a qualified physician.',
    extractedValues: {
      hemoglobin: hemoglobin || 'Not detected',
      platelets: platelets || 'Not detected',
      wbc: wbc || 'Not detected',
      rbc: rbc || 'Not detected'
    },
    observations: observations.length > 0 ? observations : ['No standard metrics detected in manual entry.'],
    donationEligibility,
    requiresMedicalStaffApproval: true,
    aiIndependentApproval: false,
    status: reportSummary
  };
}

module.exports = { analyzeReportText };
