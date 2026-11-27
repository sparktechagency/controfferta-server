export type IProviderDashboardOverview = {
  availableCredits: number;
  unlockedLeads: number;
  availableLeads: number;
  creditsUsed: number;
};

export type IAdminDashboardOverview = {
  totalUsers: number;
  totalBuyers: number;
  totalCompanies: number;
  totalLeads: number;
  soldLeads: number;
  creditsPurchased: number;
};
