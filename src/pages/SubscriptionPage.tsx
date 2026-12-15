import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Check, X, Crown, Zap, Mail } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Skeleton } from '@/components/ui/skeleton';

const plans = {
  free: {
    name: 'Free Plan',
    price: 0,
    period: 'Forever',
    features: [
      { name: 'Basic billing features', included: true },
      { name: 'Purchase orders', included: true },
      { name: 'Stock management', included: true },
      { name: 'Watermark on prints', included: false, isNegative: true },
      { name: 'Limited reports', included: false, isNegative: true },
      { name: 'Delivery challan', included: false, isNegative: true },
      { name: 'Payment email automation', included: false, isNegative: true },
      { name: 'Email support', included: false, isNegative: true },
    ],
  },
  monthly: {
    name: 'Monthly Plan',
    price: 499,
    period: 'per month',
    features: [
      { name: 'All billing features', included: true },
      { name: 'Purchase orders', included: true },
      { name: 'Stock management', included: true },
      { name: 'No watermark on prints', included: true },
      { name: 'Unlimited reports', included: true },
      { name: 'Priority email support', included: true },
      { name: 'Delivery challan', included: true },
      { name: 'Payment email automation', included: true },
      { name: 'Work tracking', included: true },
    ],
  },
  yearly: {
    name: 'Yearly Plan',
    price: 5499,
    period: 'per year',
    savings: 489,
    features: [
      { name: 'All billing features', included: true },
      { name: 'Purchase orders', included: true },
      { name: 'Stock management', included: true },
      { name: 'No watermark on prints', included: true },
      { name: 'Unlimited reports', included: true },
      { name: 'Priority email support', included: true },
      { name: 'Delivery challan', included: true },
      { name: 'Payment email automation', included: true },
      { name: 'Work tracking', included: true },
      { name: 'Save ₹489 per year', included: true, highlight: true },
    ],
  },
};

type PaidPlan = 'monthly' | 'yearly';

export default function SubscriptionPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();

  if (!profile) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-64" />
        <div className="grid md:grid-cols-3 gap-6">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  const isAdmin = profile.role === 'admin';
  const hasActivePaidSubscription =
    profile.subscription_plan !== 'free' &&
    profile.subscription_status === 'active' &&
    (!profile.subscription_end_date || new Date(profile.subscription_end_date) > new Date());
  const hasAdminGrantedAccess = profile.admin_premium_access;
  const currentPlan = hasActivePaidSubscription ? profile.subscription_plan : 'free';
  const isFreePlanCurrent = currentPlan === 'free' && !isAdmin && !hasAdminGrantedAccess;

  const requestPremiumAccess = (plan: PaidPlan) => {
    navigate('/help', {
      state: {
        subject: 'Premium access request',
        message: `I would like to request the ${plans[plan].name} (₹${plans[plan].price} ${plans[plan].period}) plan. Please contact me with the next steps.`,
      },
    });
  };

  const renderFeatures = (features: typeof plans.free.features) => (
    <ul className="space-y-2">
      {features.map((feature) => (
        <li key={feature.name} className="flex items-start gap-2">
          {feature.included ? (
            <Check className="mt-0.5 h-5 w-5 flex-shrink-0 text-green-500" />
          ) : (
            <X className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-500" />
          )}
          <span className={feature.isNegative ? 'text-muted-foreground' : ''}>
            {feature.name}
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Subscription Plans</h1>
          <p className="mt-1 text-muted-foreground">
            Contact us to request premium access. Plans cannot be purchased directly in the app.
          </p>
        </div>
        {isAdmin && (
          <Badge variant="default" className="text-sm">
            <Crown className="mr-1 h-4 w-4" />
            Admin - Full Access
          </Badge>
        )}
      </div>

      {hasAdminGrantedAccess && !isAdmin && (
        <Card className="border-primary bg-primary/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <Zap className="h-5 w-5 text-primary" />
              <p className="font-medium">Premium access granted by an administrator</p>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Your access remains active until an administrator revokes it.
            </p>
          </CardContent>
        </Card>
      )}

      {hasActivePaidSubscription && !hasAdminGrantedAccess && !isAdmin && (
        <Card className="border-primary bg-primary/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <Zap className="h-5 w-5 text-primary" />
              <p className="font-medium">
                You are currently on the <span className="capitalize text-primary">{currentPlan}</span> plan
              </p>
            </div>
            {profile.subscription_end_date && (
              <p className="mt-1 text-sm text-muted-foreground">
                Valid until: {new Date(profile.subscription_end_date).toLocaleDateString()}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        <Card className={isFreePlanCurrent ? 'border-primary' : ''}>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              {plans.free.name}
              {isFreePlanCurrent && <Badge variant="secondary">Current</Badge>}
            </CardTitle>
            <CardDescription>
              <span className="text-3xl font-bold">₹{plans.free.price}</span>
              <span className="ml-2 text-muted-foreground">{plans.free.period}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {renderFeatures(plans.free.features)}
            <Button variant="outline" className="w-full" disabled>
              {isFreePlanCurrent ? 'Current Plan' : 'Included'}
            </Button>
          </CardContent>
        </Card>

        <Card className={currentPlan === 'monthly' && !hasAdminGrantedAccess ? 'border-primary' : ''}>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              {plans.monthly.name}
              {currentPlan === 'monthly' && !hasAdminGrantedAccess && <Badge>Active</Badge>}
            </CardTitle>
            <CardDescription>
              <span className="text-3xl font-bold">₹{plans.monthly.price}</span>
              <span className="ml-2 text-muted-foreground">{plans.monthly.period}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {renderFeatures(plans.monthly.features)}
            <Button
              className="w-full"
              onClick={() => requestPremiumAccess('monthly')}
              disabled={isAdmin || hasAdminGrantedAccess || currentPlan === 'monthly'}
            >
              {isAdmin
                ? 'Admin full access'
                : hasAdminGrantedAccess
                  ? 'Access granted by admin'
                  : currentPlan === 'monthly'
                    ? 'Current Plan'
                    : 'Contact us to request'}
            </Button>
          </CardContent>
        </Card>

        <Card className={`${currentPlan === 'yearly' && !hasAdminGrantedAccess ? 'border-primary' : ''} relative`}>
          <div className="absolute -top-3 left-1/2 -translate-x-1/2">
            <Badge className="bg-green-500 hover:bg-green-600">Save ₹{plans.yearly.savings}</Badge>
          </div>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              {plans.yearly.name}
              {currentPlan === 'yearly' && !hasAdminGrantedAccess && <Badge>Active</Badge>}
            </CardTitle>
            <CardDescription>
              <span className="text-3xl font-bold">₹{plans.yearly.price}</span>
              <span className="ml-2 text-muted-foreground">{plans.yearly.period}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2">
              {plans.yearly.features.map((feature) => (
                <li key={feature.name} className="flex items-start gap-2">
                  <Check className={`mt-0.5 h-5 w-5 flex-shrink-0 ${feature.highlight ? 'text-green-600' : 'text-green-500'}`} />
                  <span className={feature.highlight ? 'font-semibold text-green-600' : ''}>
                    {feature.name}
                  </span>
                </li>
              ))}
            </ul>
            <Button
              className="w-full bg-green-600 hover:bg-green-700"
              onClick={() => requestPremiumAccess('yearly')}
              disabled={isAdmin || hasAdminGrantedAccess || currentPlan === 'yearly'}
            >
              {isAdmin
                ? 'Admin full access'
                : hasAdminGrantedAccess
                  ? 'Access granted by admin'
                  : currentPlan === 'yearly'
                    ? 'Current Plan'
                    : 'Contact us to request'}
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Need premium access?
          </CardTitle>
          <CardDescription>
            Send our support team a request and we will contact you about the available options.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={() => requestPremiumAccess('monthly')}>Contact us</Button>
        </CardContent>
      </Card>
    </div>
  );
}
