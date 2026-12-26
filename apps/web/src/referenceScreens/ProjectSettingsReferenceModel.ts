import { commonText } from "../i18n/commonText.js";
import { settingsText } from "../i18n/settingsText.js";
import {
  Database,
  Eye,
  KeyRound,
  Link2,
  ShieldCheck,
  SlidersHorizontal,
  Users
} from "lucide-react";

import {
  type ApiTokenScope,
  type IntegrationLinkProvider,
  type ProjectMember,
  type ProjectSettings
} from "../projectSettings.js";

export type SettingsTab =
  "access" | "tokens" | "visibility" | "integrations" | "retention" | "fields";
export type ApiStatus = "error" | "loading" | "ready";

export type TokenDraft = {
  name: string;
  owner: string;
  expiresAt: string;
  scopes: ApiTokenScope[];
};

export const tabs: Array<{ id: SettingsTab; label: string; icon: typeof ShieldCheck }> = [
  { id: "access", label: commonText.access, icon: Users },
  { id: "tokens", label: settingsText.apiTokens, icon: KeyRound },
  { id: "visibility", label: settingsText.visibility, icon: Eye },
  { id: "integrations", label: commonText.integrations, icon: Link2 },
  { id: "retention", label: commonText.retention, icon: Database },
  { id: "fields", label: commonText.fields, icon: SlidersHorizontal }
];

export function parseSettingsTab(value: string | undefined): SettingsTab {
  return tabs.some((tab) => tab.id === value) ? (value as SettingsTab) : "access";
}

export const visibilityLabels: Record<ProjectSettings["project"]["visibility"], string> = {
  internal: settingsText.internal,
  private: settingsText.private,
  "public-demo": settingsText.publicDemo
};

export const memberSourceLabels: Record<ProjectMember["source"], string> = {
  manual: settingsText.manual,
  scim: "SCIM",
  sso: "SSO",
  token: commonText.token
};

export function getProviderLinkTemplate(provider: IntegrationLinkProvider): string {
  return `${provider.baseUrl}${provider.suffixTemplate}`;
}

export function patchProviderLinkTemplate(
  template: string
): Pick<IntegrationLinkProvider, "baseUrl" | "suffixTemplate"> {
  const markerIndex = template.indexOf("{value}");
  if (markerIndex === -1) {
    return {
      baseUrl: template,
      suffixTemplate: ""
    };
  }

  return {
    baseUrl: template.slice(0, markerIndex),
    suffixTemplate: template.slice(markerIndex)
  };
}

export const defaultTokenDraft: TokenDraft = {
  expiresAt: "90",
  name: commonText.newApiToken,
  owner: "",
  scopes: ["launches:write", "results:write"]
};
