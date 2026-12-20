package org.shaper.mail;
class ModelPolicyTest {
    static void expect(boolean good, String id, long total, long free, boolean engine) {
        if (ModelPolicy.blocked(id,total,free,engine).isEmpty()!=good) throw new AssertionError(id);
    }
    public static void main(String[] args) {
        String s=ModelPolicy.SMALL,l=ModelPolicy.LARGE;
        expect(false,s,-1,-1,true);
        expect(false,s,2500000000L,1200000000L,true);
        expect(true,s,2600000000L,850000000L,true);
        expect(false,l,5100000000L,2000000000L,true);
        expect(true,l,5200000000L,1500000000L,true);
        expect(false,l,8000000000L,1499999999L,true);
        expect(true,s,8000000000L,1200000000L,true);
        expect(false,s,8000000000L,1200000000L,false);
        expect(false,l,8000000000L,0,true);
        expect(false,ModelPolicy.LIQUID,3400000000L,1400000000L,true);
        expect(true,ModelPolicy.LIQUID,3500000000L,1100000000L,true);
        expect(false,ModelPolicy.PROOF,4000000000L,1199999999L,true);
        expect(true,ModelPolicy.PROOF,2600000000L,1200000000L,true);
        for(String id : new String[]{ModelPolicy.PROOF_EN,ModelPolicy.PROOF_ES}) {
            expect(true,id,2600000000L,1200000000L,true);
            expect(false,id,2599999999L,1200000000L,true);
            expect(false,id,5000000000L,1199999999L,true);
            expect(false,id,5000000000L,1500000000L,false);
        }
        System.out.println("21 memory and ABI checks passed");
    }
}
