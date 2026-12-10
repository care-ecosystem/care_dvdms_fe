export interface PrintTemplate {
  slug: string;
  page?: {
    size?: "A4" | "A5" | "Letter" | "Legal";
    orientation?: "portrait" | "landscape";
    margin?: { top: number; right: number; bottom: number; left: number };
  };
  branding?: {
    logo?: {
      url: string;
      width?: number;
      height?: number;
      alignment: "left" | "center" | "right";
    };
    header_image?: { url: string; height?: number };
    footer_image?: { url: string; height?: number };
  };
}

export interface Facility {
  id: string;
  name: string;
  address?: string | null;
  phone_number?: string | null;
  permissions?: string[];
  print_templates?: PrintTemplate[];
}
