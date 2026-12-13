'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api } from './api';
import { stripLoginSuccessParam } from './auth-errors';
import type { User, ProjectItem } from './types';

interface AuthContextValue {
  user: User | null;
  projects: ProjectItem[];
  activeProject: ProjectItem | null;
  setActiveProject: (project: ProjectItem) => void;
  isLoading: boolean;
  isAuthenticated: boolean;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  createProject: (name: string, slug?: string) => Promise<ProjectItem>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const PUBLIC_ROUTES = ['/login', '/register'];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const [user, setUser] = useState<User | null>(null);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProject, setActiveProjectState] = useState<ProjectItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const isPublicRoute = PUBLIC_ROUTES.some((route) => pathname.startsWith(route));
  const isPublicRouteRef = useRef(isPublicRoute);
  isPublicRouteRef.current = isPublicRoute;

  const inFlightRefreshRef = useRef<Promise<void> | null>(null);

  const setActiveProject = useCallback((project: ProjectItem) => {
    setActiveProjectState(project);
    try {
      localStorage.setItem('tp_active_project_id', project.id);
    } catch {
      // ignore localStorage disabled
    }
  }, []);

  const refreshUser = useCallback(async () => {
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const request = (async () => {
      try {
        setIsLoading(true);
        const res = await api.getMe();
        setUser(res.user);
        setProjects(res.projects || []);

        // Restore stored project or fallback to first
        let selected: ProjectItem | undefined;
        try {
          const storedId = localStorage.getItem('tp_active_project_id');
          if (storedId) {
            selected = res.projects?.find((p) => p.id === storedId);
          }
        } catch {}

        if (!selected && res.projects?.length > 0) {
          selected = res.projects[0];
        }

        if (selected) {
          setActiveProjectState(selected);
        }

        // Remove backend OAuth ?login=success query parameter after session loads
        if (typeof window !== 'undefined') {
          const cleanedUrl = stripLoginSuccessParam(
            window.location.pathname,
            window.location.search,
            window.location.hash,
          );
          if (cleanedUrl) {
            window.history.replaceState(null, '', cleanedUrl);
          }
        }
      } catch {
        setUser(null);
        setProjects([]);
        setActiveProjectState(null);

        // If on protected route, redirect to login
        if (!isPublicRouteRef.current) {
          router.replace('/login');
        }
      } finally {
        inFlightRefreshRef.current = null;
        setIsLoading(false);
      }
    })();

    inFlightRefreshRef.current = request;
    return request;
  }, [router]);

  useEffect(() => {
    api.setUnauthorizedHandler(() => {
      setUser(null);
      setProjects([]);
      setActiveProjectState(null);
      try {
        localStorage.removeItem('tp_active_project_id');
      } catch {}
      if (!isPublicRouteRef.current) {
        router.replace('/login');
      }
    });
    return () => api.setUnauthorizedHandler(null);
  }, [router]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // Redirect unauthenticated users from protected routes, and authenticated users from login/register
  useEffect(() => {
    if (isLoading) return;
    if (!user && !isPublicRoute) {
      router.replace('/login');
    } else if (user && isPublicRoute) {
      router.replace('/');
    }
  }, [isLoading, user, isPublicRoute, router]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch (err) {
      console.warn('Logout request failed:', err);
    } finally {
      setUser(null);
      setProjects([]);
      setActiveProjectState(null);
      try {
        localStorage.removeItem('tp_active_project_id');
      } catch {}
      router.push('/login');
    }
  }, [router]);

  const createProject = useCallback(
    async (name: string, slug?: string): Promise<ProjectItem> => {
      const res = await api.createProject(name, slug);
      const newProj = res.project;
      setProjects((prev) => [...prev, newProj]);
      setActiveProject(newProj);
      return newProj;
    },
    [setActiveProject],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        projects,
        activeProject,
        setActiveProject,
        isLoading,
        isAuthenticated: !!user,
        refreshUser,
        logout,
        createProject,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
