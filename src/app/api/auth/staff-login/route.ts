import { NextRequest, NextResponse } from 'next/server';
import { verifyPassword, generateAccessToken } from '@/lib/auth';
import { getStaffByEmail, getRestaurantById, getRestaurantBySlug } from '@/lib/db';
import { checkRestaurantOperatingHours } from '@/lib/operating-hours';
import { withObservability } from '@/lib/observability';
import { setStaffAuthCookies } from '@/lib/auth-cookies';

async function _POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, password } = body;

    if (!email || !password) {
      return NextResponse.json({ success: false, error: 'Email and password are required' }, { status: 400 });
    }

    const requestedSlug = (
      request.headers.get('x-restaurant-slug') ||
      body.restaurant_slug ||
      body.slug ||
      ''
    )
      .toString()
      .trim();
    const targetRestaurant = requestedSlug ? await getRestaurantBySlug(requestedSlug) : null;
    if (requestedSlug && !targetRestaurant) {
      return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const userEmail = email.trim();

    const staff = await getStaffByEmail(userEmail);
    if (!staff || !staff.is_active) {
      return NextResponse.json({ success: false, error: 'Invalid credentials or inactive account' }, { status: 401 });
    }

    const isValid = await verifyPassword(password, staff.password);
    if (!isValid) {
      return NextResponse.json({ success: false, error: 'Invalid credentials' }, { status: 401 });
    }

    if (targetRestaurant && staff.restaurant_id !== targetRestaurant.id) {
      return NextResponse.json({ success: false, error: 'Invalid credentials for this restaurant' }, { status: 401 });
    }

    const restaurant = await getRestaurantById(staff.restaurant_id);
    if (!restaurant) {
      return NextResponse.json({ success: false, error: 'Associated restaurant not found' }, { status: 404 });
    }

    const hoursCheck = await checkRestaurantOperatingHours(staff.restaurant_id);
    if (!hoursCheck.isWithinOperatingHours) {
      return NextResponse.json(
        {
          success: false,
          code: 'OUTSIDE_OPERATING_HOURS',
          error: 'Staff login is unavailable outside operating hours',
        },
        { status: 403 }
      );
    }

    const token = await generateAccessToken({
      userId: staff.id,
      email: staff.email,
      name: staff.name,
      isAdmin: false,
      isStaff: true,
      role: staff.role,
      restaurantId: staff.restaurant_id,
      restaurantSlug: restaurant.slug,
      restaurantName: restaurant.name
    }, '1d');

    const response = NextResponse.json({
      success: true,
      token,
      user: {
        id: staff.id,
        email: staff.email,
        name: staff.name,
        role: staff.role,
        is_staff: true,
        restaurant_id: staff.restaurant_id,
        restaurant_slug: restaurant.slug,
        restaurant_name: restaurant.name
      },
    });

    setStaffAuthCookies(response, token);

    return response;
  } catch (error) {
    console.error('Staff login error:', error);
    return NextResponse.json({ success: false, error: 'Login failed' }, { status: 500 });
  }
}

export const POST = withObservability('/api/auth/staff-login', _POST);
