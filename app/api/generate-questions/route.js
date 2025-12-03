import { NextResponse } from "next/server";
import OpenAI from "openai";

// Define prompt templates for student and teacher
export const STUDENT_QUESTION_PROMPT = `
You are an expert educator generating study questions for a student.
Topic: {{topic}}

Generate 5 multiple choice questions with options. Return the response as a VALID JSON array in this format:

[
  {
    "question": "Question text",
    "options": ["Option 1", "Option 2", "Option 3", "Option 4"]
  },
  ...
]

IMPORTANT: Return ONLY the JSON array, no additional text or explanations.
`;

export const TEACHER_QUESTION_PROMPT = `
You are an expert teacher creating quiz questions for educators.
Topic: {{topic}}

Generate 5 multiple choice questions with options. Return the response as a VALID JSON array in this format:

[
  {
    "question": "Question text",
    "options": ["Option 1", "Option 2", "Option 3", "Option 4"]
  },
  ...
]

IMPORTANT: Return ONLY the JSON array, no additional text or explanations.
`;

// Helper function to extract JSON from text response
function extractJSONFromText(text) {
  try {
    // First, try to parse the entire response as JSON
    return JSON.parse(text);
  } catch (firstError) {
    console.log('Direct JSON parse failed, trying to extract JSON from text...');
    
    // Try to find JSON array pattern in the text
    const jsonMatch = text.match(/\[\s*\{[\s\S]*\}\s*\]/);
    if (jsonMatch) {
      try {
        return JSON.parse(jsonMatch[0]);
      } catch (matchError) {
        console.log('JSON extraction from text failed:', matchError.message);
      }
    }
    
    // Try to find any JSON structure
    const anyJsonMatch = text.match(/\{[\s\S]*\}/);
    if (anyJsonMatch) {
      try {
        return JSON.parse(anyJsonMatch[0]);
      } catch (anyMatchError) {
        console.log('Any JSON extraction failed:', anyMatchError.message);
      }
    }
    
    throw new Error('No valid JSON found in response');
  }
}

// Helper function to validate questions structure
function validateQuestions(questions) {
  if (!Array.isArray(questions)) {
    throw new Error('Questions is not an array');
  }
  
  return questions.map((q, index) => {
    if (!q.question || typeof q.question !== 'string') {
      throw new Error(`Question ${index + 1} missing question text`);
    }
    
    if (!Array.isArray(q.options) || q.options.length < 2) {
      throw new Error(`Question ${index + 1} has invalid options array`);
    }
    
    // Ensure all options are strings
    const validOptions = q.options.map(opt => 
      typeof opt === 'string' ? opt : String(opt)
    );
    
    return {
      question: q.question,
      options: validOptions
    };
  });
}

export async function POST(req) {
  try {
    const { userType, topic } = await req.json();

    // Validate input
    if (!topic || typeof topic !== 'string') {
      return NextResponse.json(
        { error: "Topic is required and must be a string" },
        { status: 400 }
      );
    }

    let promptTemplate = "";
    if (userType === "student") promptTemplate = STUDENT_QUESTION_PROMPT;
    else if (userType === "teacher") promptTemplate = TEACHER_QUESTION_PROMPT;
    else {
      return NextResponse.json(
        { error: "Invalid userType. Must be 'student' or 'teacher'." },
        { status: 400 }
      );
    }

    // Replace placeholder {{topic}} with actual topic
    const prompt = promptTemplate.replace("{{topic}}", topic);

    const openai = new OpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
    });

    console.log('Sending request to OpenAI...');
    
    const completion = await openai.chat.completions.create({
      model: "mistralai/mistral-7b-instruct",
      messages: [{ role: "user", content: prompt }],
      max_tokens: 2000,
      temperature: 0.7,
    });

    const responseText = completion.choices[0].message.content;
    console.log('Raw AI response:', responseText);

    // Parse and validate the response
    let parsedQuestions = [];
    try {
      const extractedData = extractJSONFromText(responseText);
      parsedQuestions = validateQuestions(extractedData);
      console.log('Successfully parsed and validated questions:', parsedQuestions.length);
      
    } catch (parseError) {
      console.warn("Failed to parse AI response as JSON:", parseError.message);
      console.log("Raw response was:", responseText);
      
      // Return a fallback with the raw text for debugging
      return NextResponse.json({
        questions: [],
        error: "Failed to parse questions",
        rawText: responseText.substring(0, 500), // Limit raw text length
        success: false
      });
    }

    return NextResponse.json({ 
      questions: parsedQuestions,
      success: true,
      count: parsedQuestions.length
    });
    
  } catch (error) {
    console.error("API error:", error?.message || error);
    
    // Handle specific OpenAI API errors
    if (error?.code === 'invalid_api_key') {
      return NextResponse.json(
        { error: "Invalid API key configuration" },
        { status: 401 }
      );
    }
    
    if (error?.code === 'rate_limit_exceeded') {
      return NextResponse.json(
        { error: "Rate limit exceeded. Please try again later." },
        { status: 429 }
      );
    }
    
    return NextResponse.json(
      { error: "Internal Server Error: " + (error?.message || 'Unknown error') },
      { status: 500 }
    );
  }
}