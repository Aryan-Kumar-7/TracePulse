export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
}

export interface SanitizedUser {
  id: string;
  email: string;
  name: string | null;
  role: string;
  avatarUrl: string | null;
  githubId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
