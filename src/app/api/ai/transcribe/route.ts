import { NextRequest, NextResponse } from 'next/server';
import { getRestaurantBySlug } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { AIService } from '@/modules/ai/ai.service';

const MAX_AUDIO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(request: NextRequest) {
  try {
    const slug = request.headers.get('x-restaurant-slug');
    if (!slug) {
      return NextResponse.json(
        { success: false, error: 'Restaurant slug is required in x-restaurant-slug header' },
        { status: 400 }
      );
    }

    const restaurant = await getRestaurantBySlug(slug);
    if (!restaurant) {
      return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const admin = await requireAdmin(request);
    if (!admin || !admin.isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Voice transcription is restricted to store administrators' },
        { status: 403 }
      );
    }

    const formData = await request.formData();
    const audioFile = formData.get('audio') as File | null;
    if (!audioFile) {
      return NextResponse.json({ success: false, error: 'Audio file is required' }, { status: 400 });
    }

    if (audioFile.size > MAX_AUDIO_SIZE_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Audio clip is too large. Please keep voice queries under 5 MB.' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await audioFile.arrayBuffer());
    const base64Audio = buffer.toString('base64');
    const mimeType = audioFile.type || 'audio/webm';

    const result = await AIService.executeGeminiRequest({
      restaurantId: restaurant.id,
      requestType: 'VOICE_TRANSCRIPTION',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: 'Transcribe the following spoken restaurant admin query verbatim into clean plain text. Return only the transcribed words without quotes, punctuation commentary, or extra explanation.',
            },
            {
              inlineData: {
                mimeType,
                data: base64Audio,
              },
            },
          ],
        },
      ],
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.message || 'Voice transcription failed' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      text: result.text.trim(),
    });
  } catch (error: any) {
    console.error('API /api/ai/transcribe POST error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to transcribe audio' },
      { status: 500 }
    );
  }
}
