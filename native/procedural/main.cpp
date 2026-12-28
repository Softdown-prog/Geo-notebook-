#include "loft.hpp"
#include <iostream>
#include <stdexcept>

int main(int argc,char** argv) {
  using namespace geo_notebook;
  try {
    if(argc==4&&std::string(argv[1])=="--radial") {
      auto number=[](const std::string& text){
        std::size_t pos=0;const auto n=std::stoll(text,&pos);
        if(pos!=text.size())throw std::invalid_argument("invalid_loft_token");
        return static_cast<Int>(n);
      };
      std::cout<<profile_json(radial_profile(number(argv[2]),number(argv[3])))<<"\n";
      return 0;
    }
    const bool obj=argc==2&&std::string(argv[1])=="--obj";
    const bool recipe=argc==2&&std::string(argv[1])=="--recipe";
    if(argc!=1&&!obj&&!recipe)throw std::invalid_argument("invalid_loft_cli_mode");
    std::string text;char c;
    while(std::cin.get(c)) {
      if(text.size()==32768)throw std::invalid_argument("loft_recipe_text_budget");
      text+=c;
    }
    const auto r=parse_loft(text);
    if(recipe){std::cout<<encode_loft(r);return 0;}
    const auto m=generate_loft(r);
    if(obj)std::cout<<mesh_obj(m);else std::cout<<mesh_json(m)<<"\n";
    return 0;
  } catch(const std::exception& e) {
    std::cerr<<e.what()<<"\n";return 2;
  }
}
