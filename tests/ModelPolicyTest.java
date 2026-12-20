package org.shaper.mail;
class ModelPolicyTest {
    static void expect(boolean good, String id, long total, long free, boolean engine) {
        if (ModelPolicy.blocked(id,total,free,engine).isEmpty()!=good) throw new AssertionError(id);
    }
    static void recommendation(String expected, long total, long usable) {
        int best=0;
        String selected="";
        for(String id : new String[]{ModelPolicy.LARGE, ModelPolicy.PROOF, ModelPolicy.LIQUID, ModelPolicy.SMALL}) {
            int rank=ModelPolicy.writingRank(id, ModelPolicy.blocked(id,total,usable,true));
            if(rank>best) {best=rank; selected=id;}
        }
        if(!expected.equals(selected)) throw new AssertionError("Unexpected recommendation: "+selected);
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
        expect(false,ModelPolicy.LIQUID,3499999999L,1500000000L,true);
        expect(true,ModelPolicy.LIQUID,3500000000L,1500000000L,true);
        expect(false,ModelPolicy.LIQUID,5936353280L,1199999999L,true);
        expect(true,ModelPolicy.LIQUID,3500000000L,1200000000L,true);
        if (!ModelPolicy.lowMemory(ModelPolicy.LIQUID,1599999999L)
            || ModelPolicy.lowMemory(ModelPolicy.LIQUID,1600000000L)
            || !ModelPolicy.lowMemory(l,2099999999L) || ModelPolicy.lowMemory(l,2100000000L)
            || ModelPolicy.lowMemory(s,900000000L) || ModelPolicy.lowMemory(ModelPolicy.PROOF,1200000000L))
            throw new AssertionError("Wrong weight repacking policy");
        recommendation(ModelPolicy.LIQUID,5936353280L,2030292992L);
        recommendation(ModelPolicy.LIQUID,5936353280L,1200000000L);
        recommendation(s,5936353280L,1199999999L);
        recommendation(s,3000000000L,1600000000L);
        recommendation("",5936353280L,849999999L);
        recommendation("",2599999999L,2100000000L);
        expect(false,ModelPolicy.PROOF,4000000000L,1199999999L,true);
        expect(true,ModelPolicy.PROOF,2600000000L,1200000000L,true);
        for(String id : new String[]{ModelPolicy.PROOF_EN,ModelPolicy.PROOF_ES}) {
            expect(true,id,2600000000L,1200000000L,true);
            expect(false,id,2599999999L,1200000000L,true);
            expect(false,id,5000000000L,1199999999L,true);
            expect(false,id,5000000000L,1500000000L,false);
        }
        System.out.println("35 memory, ABI and recommendation checks passed");
    }
}
