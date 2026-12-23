export type ItemType = 'book' | 'product' | 'website' | 'painting' | 'sketch' | 'short_film';
export type ItemStatus = 'active' | 'paused';

export interface Item {
  id: string;
  type: ItemType;
  title: string;
  slug: string;
  description: string;
  price: number | null;
  currency: string;
  external_url: string;
  cover_url: string | null;
  video_url: string | null;
  tags: string[];
  status: ItemStatus;
  last_promoted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ItemPublic {
  id: string;
  type: ItemType;
  title: string;
  slug: string;
  description: string;
  price: number | null;
  currency: string;
  external_url: string;
  cover_url: string | null;
  video_url: string | null;
  tags: string[];
  created_at: string;
}

export interface ChannelConfig {
  id: string;
  user_id: string;
  channel: string;
  enabled: boolean;
  config_json: Record<string, unknown>;
  daily_limit: number;
  updated_at: string;
}

export interface MarketingLog {
  id: string;
  item_id: string | null;
  channel: string;
  status: string;
  generated_copy: string | null;
  response_meta: Record<string, unknown>;
  created_at: string;
}

export interface DailyDigest {
  id: string;
  run_date: string;
  markdown_pack: string;
  created_at: string;
}
