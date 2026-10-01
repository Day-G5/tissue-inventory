import raw from "./catalogue.json";

/** A row as parsed from the Boulos/Belimpex price lists (prices in naira). */
export interface CatalogueItem {
  supplier: string;
  category: string;
  code: string | null;
  name: string;
  unit_in_bundle: number | null;
  bundle_ex_vat: number | null;
  bundle_inc_vat: number | null;
  rsp: number | null;
  barcode: string | null;
}

export const CATALOGUE = raw as CatalogueItem[];
