export type PlatformType = "instagram" | "facebook" | "linkedin" | "ga4" | "youtube";

export interface WorkspaceBranding {
  brand_name: string | null;
  logo_data_url: string | null;
  primary_color: string;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  workspace_id: string;
  workspace_name: string;
  workspace_type: string;
  role: "admin" | "executive" | "viewer";
  branding?: WorkspaceBranding;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  workspace_id: string;
}

export interface PlatformBreakdown {
  platform: string;
  followers: number | null;
  followers_gained: number | null;
  growth_percent: number | null;
  posts: number;
  views: number | null;
  reach: number | null;
  impressions: number | null;
  engagements: number | null;
  avg_engagement_rate: number | null;
  last_synced_at: string | null;
}

export interface OverviewKPI {
  start_date: string;
  end_date: string;
  total_followers: number | null;
  total_views: number | null;
  total_reach: number | null;
  total_impressions: number | null;
  total_engagements: number | null;
  avg_engagement_rate: number | null;
  total_posts: number;
  website_sessions: number | null;
  website_users: number | null;
  website_page_views: number | null;
  best_platform: string | null;
  platform_breakdown: PlatformBreakdown[];
}

export interface SocialPost {
  id: string;
  platform: PlatformType;
  external_post_id: string;
  published_at: string;
  media_type: string;
  caption: string;
  hashtags: string[];
  permalink: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reposts: number | null;
  saves: number | null;
  views: number | null;
  video_views: number | null;
  watch_time_seconds: number | null;
  reach: number | null;
  impressions: number | null;
  engagement_rate: number | null;
  viral_score: number | null;
  metrics_updated_at: string | null;
  ai_topic: string | null;
  ai_format_style: string | null;
  ai_sentiment: string | null;
  ai_summary: string | null;
}

export interface FollowerGrowthResponse {
  granularity: string;
  platform: string;
  start_date: string;
  end_date: string;
  series: Array<{
    period: string;
    followers_end: number | null;
    followers_gained: number | null;
  }>;
}

export interface ContentPerformanceResponse {
  group_by: string;
  platform: string;
  start_date: string;
  end_date: string;
  groups: Array<{
    group: string;
    post_count: number;
    total_engagements: number | null;
    median_views: number | null;
    median_reach: number | null;
    median_impressions: number | null;
    aggregate_engagement_rate: number | null;
  }>;
  sentiment?: {
    total: number;
    positive: number;
    neutral: number;
    negative: number;
    positive_pct: number | null;
    neutral_pct: number | null;
    negative_pct: number | null;
  };
}

export interface EngagementSeriesResponse {
  days: number;
  granularity: string;
  platform: string;
  series: Array<{
    period: string;
    likes: number;
    comments: number;
    shares: number;
  }>;
}

export interface WebsiteAnalyticsResponse {
  granularity: string;
  start_date: string;
  end_date: string;
  totals: {
    active_users: number | null;
    total_users: number | null;
    new_users: number | null;
    sessions: number | null;
    engaged_sessions: number | null;
    engagement_rate: number | null;
    page_views: number | null;
    conversions: number | null;
    avg_engagement_time_sec: number | null;
  };
  daily_series: Array<{
    period: string;
    date: string;
    sessions: number | null;
    engaged_sessions: number | null;
    engagement_rate: number | null;
    active_users: number | null;
    total_users: number | null;
    page_views: number | null;
    conversions: number | null;
  }>;
  channels: Array<{
    channel: string;
    sessions: number;
    engaged_sessions: number;
    active_users: number;
    engagement_rate: number | null;
  }>;
  traffic_sources: Array<{
    source_medium: string;
    channel: string;
    sessions: number;
    engaged_sessions: number;
    active_users: number;
    engagement_rate: number | null;
  }>;
  landing_pages: Array<{
    landing_page: string;
    page_views: number;
    sessions: number;
    active_users: number;
  }>;
}

export interface ExcelDataset {
  id: string;
  workspace_id: string;
  name: string;
  source_filename: string;
  category: string;
  sheet_name: string;
  row_count: number;
  columns_schema: Array<{ name: string; dtype: string }>;
  summary_stats: { row_count: number; numeric_sums: Record<string, number | null> };
  created_at: string;
}

export interface ChartSpec {
  type: "bar" | "line";
  title: string;
  xKey: string;
  yKeys: string[];
  data: Array<Record<string, unknown>>;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tool_calls: Array<{ tool: string; args: Record<string, unknown> }>;
  chart_spec: ChartSpec | null;
  created_at: string;
}

export interface ChatAskResponse {
  session_id: string;
  answer: string;
  tool_calls: Array<{ tool: string; args: Record<string, unknown> }>;
  chart_spec: ChartSpec | null;
}

export interface ConnectedAccount {
  id: string;
  workspace_id: string;
  platform: PlatformType;
  external_account_id: string;
  display_name: string;
  status: "connected" | "expired" | "error" | "disconnected";
  last_synced_at: string | null;
  sync_error: string | null;
  account_metadata: Record<string, unknown>;
}
