import { useAuth } from "../context/AuthContext";
import { useLicense } from "../context/LicenseContext";
import { AppFeatureKey } from "../types";

export type FeatureBlockReason = "license" | "permission" | null;

export function useFeatureAccess() {
  const { isFeatureLocked, openLicenseModal } = useLicense();
  const {
    isLoginRequired,
    isSuperuser,
    hasPermission,
    openPermissionDeniedModal,
  } = useAuth();

  const getBlockReason = (feature: AppFeatureKey): FeatureBlockReason => {
    if (isFeatureLocked(feature)) return "license";
    if (isLoginRequired && !isSuperuser && !hasPermission(feature)) {
      return "permission";
    }
    return null;
  };

  const isBlocked = (feature: AppFeatureKey): boolean => {
    return getBlockReason(feature) !== null;
  };

  const requestFeatureAccess = (feature: AppFeatureKey, featureLabel: string) => {
    const reason = getBlockReason(feature);
    if (reason === "permission") {
      openPermissionDeniedModal(featureLabel);
      return;
    }
    openLicenseModal(featureLabel);
  };

  return {
    getBlockReason,
    isBlocked,
    requestFeatureAccess,
  };
}
