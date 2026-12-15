import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Loader2, ShieldCheck } from 'lucide-react';
import {
  getGstVerificationQuota,
  purchaseGstVerificationCredits,
  verifyGstNumber,
  type GstQuota,
  type GstVerificationCategory,
  type GstVerificationResult,
} from '@/lib/gstVerification';

interface GstVerificationControlsProps {
  category: GstVerificationCategory;
  gstNumber: string;
  onVerified: (details: GstVerificationResult) => void;
}

export default function GstVerificationControls({
  category,
  gstNumber,
  onVerified,
}: GstVerificationControlsProps) {
  const [quota, setQuota] = useState<GstQuota | null>(null);
  const [loadingQuota, setLoadingQuota] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [buyingCredits, setBuyingCredits] = useState(false);
  const requestInFlight = useRef(false);

  useEffect(() => {
    let active = true;
    getGstVerificationQuota(category)
      .then((result) => {
        if (active) setQuota(result);
      })
      .catch((error: unknown) => {
        console.error('Failed to load GST verification quota:', error);
        if (active) toast.error(error instanceof Error ? error.message : 'Failed to load GST quota');
      })
      .finally(() => {
        if (active) setLoadingQuota(false);
      });

    return () => {
      active = false;
    };
  }, [category]);

  const handleVerify = async () => {
    const normalizedGstNumber = gstNumber.trim().toUpperCase();
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(normalizedGstNumber)) {
      toast.error('Enter a valid 15-character GSTIN');
      return;
    }
    if (requestInFlight.current) return;

    requestInFlight.current = true;
    setVerifying(true);
    try {
      const result = await verifyGstNumber(normalizedGstNumber, category);
      setQuota(result.quota);
      onVerified(result);
      toast.success(
        result.api_call_made
          ? `GSTIN verified successfully${result.status ? ` (${result.status})` : ''}`
          : `GSTIN verified from saved details; no new API call${result.status ? ` (${result.status})` : ''}`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to verify GSTIN');
    } finally {
      requestInFlight.current = false;
      setVerifying(false);
    }
  };

  const handlePurchase = async () => {
    setBuyingCredits(true);
    try {
      await purchaseGstVerificationCredits(setQuota, category);
      toast.success('250 GST verification credits added');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'GST credit purchase failed');
    } finally {
      setBuyingCredits(false);
    }
  };

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={verifying || gstNumber.trim().length !== 15}
        onClick={() => void handleVerify()}
      >
        {verifying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
        {verifying ? 'Verifying...' : 'Verify GSTIN'}
      </Button>

      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        {loadingQuota ? (
          <span>Loading GST verification quota...</span>
        ) : quota ? (
          <span>
            Free {category} verifications: {quota.free_used}/50 used; paid credits: {quota.paid_credits}
          </span>
        ) : null}
        {!loadingQuota && quota?.free_remaining === 0 && quota.paid_credits === 0 && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0"
            disabled={buyingCredits}
            onClick={() => void handlePurchase()}
          >
            {buyingCredits ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Buy 250 verifications for ₹250
          </Button>
        )}
      </div>
    </div>
  );
}
