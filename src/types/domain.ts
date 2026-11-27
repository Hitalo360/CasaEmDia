export type ExpenseType = 'house' | 'personal';
export type SplitMode = 'none' | 'equal' | 'custom';
export type SettlementStatus = 'pending' | 'settled';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  avatar_color: string;
}

export interface Family {
  id: string;
  name: string;
  invite_code: string;
  created_by: string;
  created_at: string;
}

export interface FamilyMember {
  id: string;
  family_id: string;
  user_id: string;
  display_name: string;
  role: 'admin' | 'member';
  joined_at: string;
}

export interface Category {
  id: string;
  family_id: string | null;
  name: string;
  slug: string;
  icon: string;
  color: string;
  is_default: boolean;
}

export interface ExpenseSplit {
  id?: string;
  expense_id?: string;
  family_id?: string;
  member_id: string;
  percentage: number;
  amount_cents: number;
}

export interface ReceiptLineItem {
  name: string;
  quantity: number;
  unit: string | null;
  unit_price_cents: number | null;
  total_price_cents: number | null;
}

export interface ReceiptOcrRawJson {
  merchant_cnpj?: string | null;
  items?: ReceiptLineItem[];
  [key: string]: unknown;
}

export interface ReceiptRecord {
  id: string;
  family_id: string;
  expense_id: string | null;
  uploaded_by: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number | null;
  file_hash: string;
  merchant_name: string | null;
  receipt_date: string | null;
  subtotal_cents: number | null;
  discount_cents: number | null;
  total_cents: number | null;
  amount_paid_cents: number | null;
  change_cents: number | null;
  suggested_category: string | null;
  ocr_confidence: number | null;
  ocr_raw_json?: ReceiptOcrRawJson | null;
  created_at: string;
}

export interface Expense {
  id: string;
  family_id: string;
  created_by: string;
  paid_by_member_id: string;
  owner_member_id: string | null;
  category_id: string | null;
  description: string;
  amount_cents: number;
  purchase_date: string; // YYYY-MM-DD
  expense_type: ExpenseType;
  is_shared: boolean;
  split_mode: SplitMode;
  notes: string | null;
  created_at: string;
  updated_at: string;
  expense_splits?: ExpenseSplit[];
  receipts?: ReceiptRecord[];
}

export interface Settlement {
  id: string;
  family_id: string;
  reference_year: number;
  reference_month: number;
  from_member_id: string;
  to_member_id: string;
  amount_cents: number;
  status: SettlementStatus;
  notes: string | null;
  settled_at: string | null;
  created_at: string;
}

export interface ReceiptOcrExtraction {
  merchant_name: string | null;
  merchant_cnpj: string | null;
  purchase_date: string | null; // YYYY-MM-DD
  subtotal_cents: number | null;
  discount_cents: number | null;
  total_cents: number | null;
  amount_paid_cents: number | null;
  change_cents: number | null;
  suggested_category: string;
  additional_notes: string | null;
  items: ReceiptLineItem[];
  confidence: number; // 0 a 1
  unreadable: boolean;
  unreadable_reason: string | null;
}

export interface DuplicateMatch {
  reason: 'same_receipt_file' | 'same_amount_date_merchant' | 'same_amount_and_date';
  message: string;
  existingExpenseId: string;
  existingDescription: string;
  existingDate: string;
  existingAmountCents: number;
}

export interface MemberFinancialSummary {
  memberId: string;
  displayName: string;
  totalSpentOverallCents: number;
  personalExpensesCents: number;
  sharedPaidCents: number;
  sharedResponsibilityCents: number;
  netBalanceCents: number; // > 0 recebe, < 0 deve pagar
}

export interface MonthlySettlementResult {
  year: number;
  month: number;
  totalMonthCents: number;
  totalHouseCents: number;
  sharedHouseCents: number;
  nonSharedHouseCents: number;
  totalPersonalCents: number;
  memberSummaries: MemberFinancialSummary[];
  transfer: {
    fromMemberId: string;
    fromMemberName: string;
    toMemberId: string;
    toMemberName: string;
    amountCents: number;
  } | null;
}
