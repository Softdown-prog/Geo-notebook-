#include "loft.hpp"
#include <algorithm>
#include <locale>
#include <numeric>
#include <set>
#include <sstream>
#include <stdexcept>

namespace geo_notebook {
namespace {
void check(bool ok,const char* code) { if(!ok) throw std::invalid_argument(code); }
Int bound(Int n,Int lo,Int hi) { check(n>=lo&&n<=hi,"loft_integer_domain");return n; }
void valid_grid(Int grid) {
  const Int grids[]={1,10,100,1000,10000,100000,1000000};
  bound(grid,1,1000000);
  check(std::find(std::begin(grids),std::end(grids),grid)!=std::end(grids),"loft_grid_power_of_ten");
}
void validate(const LoftRecipe& r) {
  valid_grid(r.units_per_world);
  check(r.profile.size()>=3&&r.profile.size()<=128,"loft_profile_count");
  check(r.layers.size()>=2&&r.layers.size()<=256,"loft_layer_count");
  check(r.profile.size()*r.layers.size()<=16384,"loft_vertex_budget");
  for(const auto& p:r.profile) for(Int x:p) bound(x,-10000,10000);
  for(std::size_t i=0;i<r.layers.size();++i) {
    const auto& l=r.layers[i];
    bound(l.z,-100000000,100000000);bound(l.scale,1,10000);
    bound(l.x,-100000000,100000000);bound(l.y,-100000000,100000000);
    check(i==0||l.z>r.layers[i-1].z,"loft_layer_order");
  }
}
Int orient(const Point2& a,const Point2& b,const Point2& c) {
  return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
}
Int area2(const std::vector<Point2>& p) {
  Int result=0;for(std::size_t i=0;i<p.size();++i) {
    const auto& a=p[i];const auto& b=p[(i+1)%p.size()];result+=a[0]*b[1]-a[1]*b[0];
  }
  return result;
}
bool between(Int a,Int x,Int b) { return std::min(a,b)<=x&&x<=std::max(a,b); }
bool on(const Point2& a,const Point2& b,const Point2& c) {
  return orient(a,b,c)==0&&between(a[0],c[0],b[0])&&between(a[1],c[1],b[1]);
}
bool opposite(Int x,Int y) { return (x>0&&y<0)||(x<0&&y>0); }
bool intersects(const Point2& a,const Point2& b,const Point2& c,const Point2& d) {
  return (opposite(orient(a,b,c),orient(a,b,d))&&opposite(orient(c,d,a),orient(c,d,b)))||
    on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
}
std::vector<Point2> ccw(std::vector<Point2> p) {
  const auto n=p.size();
  check(std::set<Point2>(p.begin(),p.end()).size()==n,"loft_duplicate_profile_vertex");
  for(std::size_t i=0;i<n;++i) {
    check(orient(p[(i+n-1)%n],p[i],p[(i+1)%n])!=0,"loft_collinear_profile_corner");
    for(std::size_t j=i+1;j<n;++j) {
      const auto a=(i+1)%n,b=(j+1)%n;
      if(a==j||b==i)continue;
      check(!intersects(p[i],p[a],p[j],p[b]),"loft_profile_self_intersection");
    }
  }
  Int a=area2(p);check(a!=0,"loft_zero_profile_area");
  if(a<0)std::reverse(p.begin()+1,p.end());
  return p;
}
bool inside(const Point2& p,const Point2& a,const Point2& b,const Point2& c) {
  return orient(a,b,p)>=0&&orient(b,c,p)>=0&&orient(c,a,p)>=0;
}
std::vector<Face> triangulate(const std::vector<Point2>& p) {
  std::vector<std::size_t> live(p.size());std::iota(live.begin(),live.end(),std::size_t{0});
  std::vector<Face> out;
  while(live.size()>3) {
    bool found=false;
    for(std::size_t j=0;j<live.size();++j) {
      const auto a=live[(j+live.size()-1)%live.size()],b=live[j],c=live[(j+1)%live.size()];
      if(orient(p[a],p[b],p[c])<=0)continue;
      bool blocked=false;
      for(const auto k:live)if(k!=a&&k!=b&&k!=c&&inside(p[k],p[a],p[b],p[c])){blocked=true;break;}
      if(blocked)continue;
      out.push_back({a,b,c});live.erase(live.begin()+static_cast<std::ptrdiff_t>(j));found=true;break;
    }
    check(found,"loft_triangulation_unresolved");
  }
  check(orient(p[live[0]],p[live[1]],p[live[2]])>0,"loft_degenerate_cap");
  out.push_back({live[0],live[1],live[2]});return out;
}
Int next(std::istream& in) {
  std::string s;check(bool(in>>s),"invalid_loft_token");
  std::size_t start=s[0]=='-'?1:0;
  check(s.size()>start&&s.size()-start<=9,"invalid_loft_token");
  check(s.size()-start==1||s[start]!='0',"invalid_loft_token");
  for(std::size_t i=start;i<s.size();++i)check(s[i]>='0'&&s[i]<='9',"invalid_loft_token");
  return std::stoll(s);
}
std::string rational(Int n,Int d) {
  const Int k=std::gcd(n,d);
  return d==k?std::to_string(n/k):std::to_string(n/k)+"/"+std::to_string(d/k);
}
std::string decimal(Int n,Int d) {
  const std::string sign=n<0?"-":"";
  const Int a=n<0?-n:n,whole=a/d,rest=a%d;
  if(!rest)return sign+std::to_string(whole);
  std::string s=std::to_string(rest);
  s.insert(0,std::to_string(d).size()-1-s.size(),'0');
  while(s.back()=='0')s.pop_back();
  return sign+std::to_string(whole)+"."+s;
}
void validate_mesh(const GridMesh& m) {
  valid_grid(m.grid);
  check(m.vertices.size()>=6&&m.vertices.size()<=16384&&m.faces.size()==2*m.vertices.size()-4,"invalid_loft_mesh");
  for(const auto& v:m.vertices)for(auto x:v)bound(x,-200000000,200000000);
  for(const auto& f:m.faces)for(auto i:f)check(i<m.vertices.size(),"invalid_loft_mesh_index");
}
std::ostringstream output_stream() {
  std::ostringstream s;s.imbue(std::locale::classic());return s;
}
}
LoftRecipe parse_loft(const std::string& text) {
  check(text.size()<=32768,"loft_recipe_text_budget");
  for(unsigned char c:text)check((c>=9&&c<=13)||(c>=32&&c<=126),"invalid_loft_token");
  std::istringstream in(text);in.imbue(std::locale::classic());
  std::string head;check(bool(in>>head)&&head=="GNLOFT1","invalid_loft_version");
  LoftRecipe r{next(in),{},{}};
  const Int n=bound(next(in),3,128),m=bound(next(in),2,256);
  for(Int i=0;i<n;++i)r.profile.push_back({next(in),next(in)});
  for(Int i=0;i<m;++i)r.layers.push_back({next(in),next(in),next(in),next(in)});
  std::string extra;check(!(in>>extra),"loft_trailing_tokens");
  validate(r);return r;
}
std::string encode_loft(const LoftRecipe& r) {
  validate(r);auto out=output_stream();
  out<<"GNLOFT1 "<<r.units_per_world<<" "<<r.profile.size()<<" "<<r.layers.size()<<"\n";
  for(const auto& p:r.profile)out<<p[0]<<" "<<p[1]<<"\n";
  for(const auto& l:r.layers)out<<l.z<<" "<<l.scale<<" "<<l.x<<" "<<l.y<<"\n";
  return out.str();
}
GridMesh generate_loft(const LoftRecipe& r) {
  validate(r);const auto p=ccw(r.profile);const auto cap=triangulate(p);const auto n=p.size();
  GridMesh m{r.units_per_world,{},{}};
  m.vertices.reserve(n*r.layers.size());m.faces.reserve(2*n*r.layers.size()-4);
  for(const auto& l:r.layers)for(const auto& v:p)m.vertices.push_back({l.x+l.scale*v[0],l.y+l.scale*v[1],l.z});
  for(const auto& f:cap)m.faces.push_back({f[0],f[2],f[1]});
  for(std::size_t j=0;j+1<r.layers.size();++j)for(std::size_t i=0;i<n;++i) {
    const auto a=j*n+i,b=j*n+(i+1)%n,c=b+n,d=a+n;
    m.faces.push_back({a,b,c});m.faces.push_back({a,c,d});
  }
  const auto end=(r.layers.size()-1)*n;
  for(const auto& f:cap)m.faces.push_back({end+f[0],end+f[1],end+f[2]});
  return m;
}
std::vector<Point2> radial_profile(Int radius,Int quarter_segments) {
  const Int r=bound(radius,1,10000),m=bound(quarter_segments,1,32);
  std::vector<Point2> out;
  for(Int q=0;q<4;++q)for(Int k=0;k<m;++k) {
    const Int d=m*m+k*k,x=(2*r*(m*m-k*k)+d)/(2*d),y=(4*r*m*k+d)/(2*d);
    if(q==0)out.push_back({x,y});else if(q==1)out.push_back({-y,x});
    else if(q==2)out.push_back({-x,-y});else out.push_back({y,-x});
  }
  return ccw(out);
}
std::string mesh_json(const GridMesh& m) {
  validate_mesh(m);
  auto out=output_stream();out<<"{\"vertices\":[";
  for(std::size_t i=0;i<m.vertices.size();++i) {
    if(i)out<<",";
    const auto& v=m.vertices[i];
    out<<"[\""<<rational(v[0],m.grid)<<"\",\""<<rational(v[1],m.grid)<<"\",\""<<rational(v[2],m.grid)<<"\"]";
  }
  out<<"],\"faces\":[";
  for(std::size_t i=0;i<m.faces.size();++i) {
    if(i)out<<",";
    const auto& f=m.faces[i];out<<"["<<f[0]<<","<<f[1]<<","<<f[2]<<"]";
  }
  out<<"]}";return out.str();
}
std::string mesh_obj(const GridMesh& m) {
  validate_mesh(m);
  auto out=output_stream();out<<"# Geo Notebook procedural loft - Softdown\n";
  for(const auto& v:m.vertices)out<<"v "<<decimal(v[0],m.grid)<<" "<<decimal(v[1],m.grid)<<" "<<decimal(v[2],m.grid)<<"\n";
  for(const auto& f:m.faces)out<<"f "<<f[0]+1<<" "<<f[1]+1<<" "<<f[2]+1<<"\n";
  return out.str();
}
std::string profile_json(const std::vector<Point2>& p) {
  auto out=output_stream();out<<"[";
  for(std::size_t i=0;i<p.size();++i){if(i)out<<",";out<<"["<<p[i][0]<<","<<p[i][1]<<"]";}
  out<<"]";return out.str();
}
}
