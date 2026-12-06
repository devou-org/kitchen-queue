export interface AuthResponse {
  success: boolean;
  message?: string;
  error?: string;
  code?: string;
  otp_token?: string;
  token?: string;
  user?: {
    id: string;
    phone?: string;
    email?: string;
    name: string;
    is_admin: boolean;
    is_staff?: boolean;
    role?: string;
    role_id?: string;
    permissions?: string[];
    restaurant_id?: string;
    restaurant_slug?: string;
  };
}

class AuthService {
  private getCommonHeaders(): Record<string, string> {
    if (typeof window === 'undefined') return {};
    const path = window.location.pathname;
    const segments = path.split('/').filter(Boolean);
    const slug = segments[0];
    return slug ? { 'x-restaurant-slug': slug } : {};
  }

  async sendOtp(phone: string): Promise<AuthResponse> {
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...this.getCommonHeaders()
        },
        body: JSON.stringify({ phone }),
      });
      return await res.json();
    } catch (error) {
      return { success: false, error: 'Network error. Please try again.' };
    }
  }

  async verifyOtp(code: string, otpToken: string): Promise<AuthResponse> {
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...this.getCommonHeaders()
        },
        body: JSON.stringify({ code, otp_token: otpToken }),
      });
      const data = await res.json();
      if (data.success && data.token) {
        if (typeof window !== 'undefined') {
          localStorage.setItem('auth_token', data.token);
          if (data.user) {
            localStorage.setItem('user', JSON.stringify(data.user));
          }
        }
      }
      return data;
    } catch (error) {
      return { success: false, error: 'Network error. Please try again.' };
    }
  }

  async adminLogin(email: string, password: string): Promise<AuthResponse> {
    try {
      const res = await fetch('/api/auth/admin-login', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...this.getCommonHeaders()
        },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (data.success && typeof window !== 'undefined') {
        if (data.token) {
          localStorage.setItem('admin_token', data.token);
          localStorage.setItem('staff_token', data.token);
        }
        if (data.user) {
          localStorage.setItem('admin_user', JSON.stringify(data.user));
        }
        if (typeof document !== 'undefined') {
          document.cookie = 'admin_logged_in=1; path=/; max-age=7776000; SameSite=Lax';
        }
      }
      return data;
    } catch (error) {
      return { success: false, error: 'Network error. Please try again.' };
    }
  }

  async centralizedLogin(email: string, password: string): Promise<AuthResponse & { slug?: string; redirect_url?: string }> {
    try {
      const res = await fetch('/api/auth/centralized-login', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...this.getCommonHeaders()
        },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (data.success && typeof window !== 'undefined') {
        if (data.token) {
          localStorage.setItem('admin_token', data.token);
          localStorage.setItem('staff_token', data.token);
        }
        if (data.user) {
          localStorage.setItem('admin_user', JSON.stringify(data.user));
        }
        if (typeof document !== 'undefined') {
          document.cookie = 'admin_logged_in=1; path=/; max-age=7776000; SameSite=Lax';
        }
      }
      return data;
    } catch (error) {
      return { success: false, error: 'Network error. Please try again.' };
    }
  }

  async refresh(): Promise<AuthResponse> {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: this.getCommonHeaders(),
      });
      const data = await res.json();
      if (data.success && data.token) {
        if (typeof window !== 'undefined') {
          if (data.user?.is_admin || data.user?.is_staff) {
            localStorage.setItem('admin_token', data.token);
            localStorage.setItem('admin_user', JSON.stringify(data.user));
            if (data.user?.is_staff) {
              localStorage.setItem('staff_token', data.token);
            }
          } else {
            localStorage.setItem('auth_token', data.token);
            if (data.user) {
              localStorage.setItem('user', JSON.stringify(data.user));
            }
          }
        }
      } else {
        this.logout();
      }
      return data;
    } catch (error) {
      // this.logout();
      return { success: false, error: 'Network error. Please try again.' };
    }
  }

  async me(): Promise<AuthResponse> {
    if (typeof window === 'undefined') return { success: false, error: 'SSR' };
    const token = localStorage.getItem('auth_token');
    
    // If no access token, try refreshing immediately
    if (!token) {
      return this.refresh();
    }
    
    try {
      const res = await fetch('/api/users/me', {
        headers: { 
          Authorization: `Bearer ${token}`,
          ...this.getCommonHeaders()
        },
      });
      
      // If access token is expired, refresh it
      if (res.status === 401) {
        return this.refresh();
      }
      
      return await res.json();
    } catch (error) {
      return { success: false, error: 'Network error. Please try again.' };
    }
  }

  logout(type?: 'admin' | 'customer') {
    if (typeof window !== 'undefined') {
      if (!type || type === 'customer') {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('user');
      }
      if (!type || type === 'admin') {
        localStorage.removeItem('admin_token');
        localStorage.removeItem('admin_user');
      }
    }
    if (typeof document !== 'undefined') {
      if (!type || type === 'customer') {
        document.cookie = 'auth_token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
      }
      if (!type || type === 'admin') {
        document.cookie = 'admin_token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
        document.cookie = 'admin_logged_in=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
        document.cookie = 'staff_token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;';
      }
    }
  }

  isAuthenticated(): boolean {
    if (typeof window === 'undefined') return false;
    return !!localStorage.getItem('auth_token');
  }

  getUser() {
    if (typeof window === 'undefined') return null;
    const user = localStorage.getItem('user');
    return user ? JSON.parse(user) : null;
  }

  getAdminUser() {
    if (typeof window === 'undefined') return null;
    const user = localStorage.getItem('admin_user');
    return user ? JSON.parse(user) : null;
  }
}

export const authService = new AuthService();
