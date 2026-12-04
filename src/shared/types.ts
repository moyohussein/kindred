// Shared types used by both Worker and web code
// Do not import Worker-only or browser-only APIs here

export interface GitHubUser {
  id: string;
  login: string;
  avatarUrl: string;
}

export interface Language {
  name: string;
  weight: number;
}

export interface SessionData {
  userId: string;
  login: string;
  avatarUrl: string;
  accessToken: string; // Never sent to client
}

export type Badge = 'ghost' | 'cursed' | 'fresh';

export interface IssueCard {
  id: string;
  githubId: number;
  title: string;
  url: string;
  repoFullName: string;
  repoStars: number;
  language: string;
  labels: string[];
  bodyExcerpt: string;
  commentCount: number;
  assigned: boolean;
  createdAt: string;
  updatedAt: string;
  badges: Badge[];
  score: number;
}

export interface Match {
  issue: IssueCard;
  blurb: string | null;
  steps: string[] | null;
  savedAt: number;
}

export interface ProfileResponse {
  login: string;
  avatarUrl: string;
  languages: Language[];
}

export interface IssuesResponse {
  issues: IssueCard[];
  nextPage: number | null;
}
