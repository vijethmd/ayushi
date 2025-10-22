const { GoogleGenerativeAI } = require("@google/generative-ai");

class GeminiService {
  constructor() {
    this.genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    this.model = this.genAI.getGenerativeModel({ model: "gemini-pro" });
    this.cache = new Map(); // Simple in-memory cache
  }

  // Generate cache key based on disease data
  generateCacheKey(diseaseId, patientsData, medicinesData) {
    const dataString = JSON.stringify({
      diseaseId,
      patientCount: patientsData.length,
      medicineCount: medicinesData.length,
      lastUpdate: new Date().toISOString().split('T')[0] // Cache by day
    });
    return Buffer.from(dataString).toString('base64');
  }

  async generateDiseaseInsights(diseaseName, patientsData, medicinesData) {
    if (!patientsData.length && !medicinesData.length) {
      return "No patient data available for analysis. Add patients and their treatment records to get AI insights.";
    }

    const cacheKey = this.generateCacheKey(diseaseName, patientsData, medicinesData);
    
    // Return cached response if available
    if (this.cache.has(cacheKey)) {
      console.log('Returning cached Gemini response');
      return this.cache.get(cacheKey);
    }

    try {
      const prompt = this.buildPrompt(diseaseName, patientsData, medicinesData);
      const result = await this.model.generateContent(prompt);
      const response = await result.response;
      const text = response.text();

      // Cache the response
      this.cache.set(cacheKey, text);
      
      // Clear cache after 24 hours (optional)
      setTimeout(() => {
        this.cache.delete(cacheKey);
      }, 24 * 60 * 60 * 1000);

      return text;
    } catch (error) {
      console.error('Gemini API Error:', error);
      return this.getFallbackAnalysis(patientsData, medicinesData);
    }
  }

  buildPrompt(diseaseName, patientsData, medicinesData) {
    // Calculate basic statistics
    const totalPatients = patientsData.length;
    const ongoingTreatments = patientsData.filter(p => p.treatment_status === 'ongoing').length;
    const curedPatients = patientsData.filter(p => p.treatment_status === 'cured').length;
    const leftAyurveda = patientsData.filter(p => p.treatment_status === 'left_ayurveda').length;
    
    // Calculate treatment duration patterns
    const treatmentDurations = [];
    patientsData.forEach(patient => {
      if (patient.created_at) {
        const created = new Date(patient.created_at);
        const now = new Date();
        const durationDays = Math.floor((now - created) / (1000 * 60 * 60 * 24));
        treatmentDurations.push(durationDays);
      }
    });
    
    const avgTreatmentDuration = treatmentDurations.length > 0 
      ? Math.round(treatmentDurations.reduce((a, b) => a + b, 0) / treatmentDurations.length)
      : 0;

    // Analyze medicine effectiveness with better logic
    const medicineEffectiveness = {};
    medicinesData.forEach(med => {
      if (!medicineEffectiveness[med.name]) {
        medicineEffectiveness[med.name] = {
          count: 0,
          positive: 0,
          negative: 0,
          neutral: 0,
          patients: new Set()
        };
      }
      
      medicineEffectiveness[med.name].count++;
      medicineEffectiveness[med.name].patients.add(med.patient_id);
      
      const response = med.response?.toLowerCase() || '';
      
      // Better response classification
      if (response.includes('improved') || response.includes('better') || response.includes('positive') || 
          response.includes('effective') || response.includes('good') || response.includes('excellent') ||
          response.includes('relief') || response.includes('reduced') || response.includes('cured')) {
        medicineEffectiveness[med.name].positive++;
      } else if (response.includes('worse') || response.includes('side effect') || response.includes('negative') || 
                 response.includes('ineffective') || response.includes('no change') || response.includes('bad') ||
                 response.includes('pain') || response.includes('allergy')) {
        medicineEffectiveness[med.name].negative++;
      } else {
        medicineEffectiveness[med.name].neutral++;
      }
    });

    // Find most used medicines
    const topMedicines = Object.entries(medicineEffectiveness)
      .sort(([,a], [,b]) => b.count - a.count)
      .slice(0, 5);

    return `
As an experienced Ayurvedic practitioner, analyze the treatment data for "${diseaseName}" and provide 1-2 paragraphs of meaningful insights.

DATA SUMMARY:
- Total patients: ${totalPatients}
- Currently under treatment: ${ongoingTreatments}
- Successfully cured: ${curedPatients}
- Patients who discontinued Ayurveda: ${leftAyurveda}
- Average treatment duration: ${avgTreatmentDuration} days

TREATMENT PATTERNS:
${patientsData.map(p => `- ${p.name} (${p.age} years): ${p.treatment_status} - "${p.history?.substring(0, 100)}..."`).join('\n')}

MEDICINE USAGE:
${topMedicines.map(([med, stats]) => 
  `- ${med}: Used ${stats.count} times with ${stats.patients.size} patients. Positive responses: ${stats.positive}, Negative: ${stats.negative}`
).join('\n')}

Please provide:
1. A brief overview of treatment trends for ${diseaseName}
2. Observations about medicine effectiveness based on patient responses
3. Any patterns in patient outcomes
4. General recommendations for Ayurvedic treatment of ${diseaseName}

Focus on practical insights that would help Ayurvedic doctors. Keep it concise (1-2 paragraphs maximum), professional, and based strictly on the available data. If data is limited, acknowledge this and provide general Ayurvedic guidance.

Write in natural paragraph format, not bullet points.
`;
  }

  getFallbackAnalysis(patientsData, medicinesData) {
    // Much better fallback analysis
    const totalPatients = patientsData.length;
    
    if (totalPatients === 0) {
      return "No patient data available for analysis. Start by adding patients and their treatment records to generate meaningful insights.";
    }

    // Calculate meaningful statistics
    const statusCounts = {};
    patientsData.forEach(patient => {
      statusCounts[patient.treatment_status] = (statusCounts[patient.treatment_status] || 0) + 1;
    });

    // Analyze medicine usage
    const medicineUsage = {};
    medicinesData.forEach(med => {
      medicineUsage[med.name] = (medicineUsage[med.name] || 0) + 1;
    });

    const mostUsedMeds = Object.entries(medicineUsage)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 3);

    let analysis = `Analysis of ${totalPatients} patient${totalPatients > 1 ? 's' : ''}:\n\n`;

    // Treatment status summary
    analysis += "Treatment Status: ";
    const statusText = [];
    if (statusCounts.ongoing) statusText.push(`${statusCounts.ongoing} ongoing`);
    if (statusCounts.cured) statusText.push(`${statusCounts.cured} cured`);
    if (statusCounts.left_ayurveda) statusText.push(`${statusCounts.left_ayurveda} discontinued Ayurveda`);
    
    analysis += statusText.length > 0 ? statusText.join(', ') : 'All patients are new to treatment';
    analysis += '.\n\n';

    // Medicine insights
    if (mostUsedMeds.length > 0) {
      analysis += "Most frequently prescribed medicines: ";
      analysis += mostUsedMeds.map(([med, count]) => `${med} (${count} times)`).join(', ');
      analysis += '.\n\n';
    }

    if (medicinesData.length > 0) {
      analysis += `Total medicine prescriptions: ${medicinesData.length}. `;
      
      // Simple effectiveness calculation
      const positiveResponses = medicinesData.filter(med => {
        const response = med.response?.toLowerCase() || '';
        return response.includes('improved') || response.includes('better') || response.includes('positive');
      }).length;
      
      const effectivenessRate = Math.round((positiveResponses / medicinesData.length) * 100);
      analysis += `Approximately ${effectivenessRate}% of prescriptions show positive patient responses.`;
    } else {
      analysis += "No medicine records available yet. Add prescription data to track treatment effectiveness.";
    }

    return analysis;
  }

  // Clear cache when data changes
  clearCacheForDisease(diseaseId) {
    const keysToDelete = [];
    for (const [key, value] of this.cache.entries()) {
      try {
        const decodedKey = Buffer.from(key, 'base64').toString();
        const keyData = JSON.parse(decodedKey);
        
        if (keyData.diseaseId == diseaseId) {
          keysToDelete.push(key);
        }
      } catch (e) {
        continue;
      }
    }
    
    keysToDelete.forEach(key => {
      this.cache.delete(key);
      console.log(`Cleared cache key: ${key}`);
    });
    
    console.log(`Cleared ${keysToDelete.length} cache entries for disease ${diseaseId}`);
  }
}

module.exports = new GeminiService();