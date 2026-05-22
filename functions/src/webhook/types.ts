export interface HotmartBuyer {
  email: string;
  name?: string;
}

export interface HotmartProduct {
  id: string;
  name?: string;
}

export interface HotmartPurchase {
  next_charge_date?: string;
  status?: string;
}

export interface HotmartEventData {
  buyer: HotmartBuyer;
  product: HotmartProduct;
  purchase: HotmartPurchase;
}

export interface HotmartEvent {
  id: string;
  event: string;
  version?: string;
  data: HotmartEventData;
}
